"""Tests API complets pour les actions en masse et l'inspection des occurrences des récurrences."""
from datetime import date
from decimal import Decimal

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Account, AccountType, Transaction


@pytest.mark.asyncio
class TestRecurringTemplatesBulkAndOccurrences:
    async def test_bulk_update_period_no_422_and_preserves_negative_expense_sign(
        self,
        client: AsyncClient,
        test_user_token: str,
        db_session: AsyncSession,
        test_user_household_id: str,
    ):
        """
        Corrige le bug HTTP 422 lors de 'Actions en masse -> Ajuster le montant' sur une dépense :
        - Accepte montant positif (63) OU négatif (-63) sans 422
        - Enregistre bien -63.00 (négatif) sur les transactions EXPENSE en base
        """
        headers = {"Authorization": f"Bearer {test_user_token}"}
        acc = Account(
            household_id=test_user_household_id,
            name="SG Maman",
            type=AccountType.CHECKING,
            initial_balance=Decimal("1000.00"),
        )
        db_session.add(acc)
        await db_session.commit()
        await db_session.refresh(acc)

        create_res = await client.post(
            "/api/v1/recurring-templates",
            json={
                "name": "Maman",
                "amount": 50.0,
                "type": "EXPENSE",
                "frequency": "MONTHLY",
                "start_date": "2027-01-30",
                "day_of_month": 30,
                "account_id": acc.id,
            },
            headers=headers,
        )
        assert create_res.status_code == 201
        tpl_id = create_res.json()["id"]

        # 1. Appel avec montant négatif (-63) -> ne renvoie PLUS 422 et stocke -63
        res_neg = await client.post(
            f"/api/v1/recurring-templates/{tpl_id}/bulk-update",
            json={
                "start_date": "2027-01-01",
                "end_date": "2027-06-30",
                "amount": -63.0,
            },
            headers=headers,
        )
        assert res_neg.status_code == 200
        assert res_neg.json()["updated_count"] >= 5

        # 2. Appel avec montant positif (75) -> stocke bien -75 (pas +75 !)
        res_pos = await client.post(
            f"/api/v1/recurring-templates/{tpl_id}/bulk-update",
            json={
                "start_date": "2027-01-01",
                "end_date": "2027-03-31",
                "amount": 75.0,
            },
            headers=headers,
        )
        assert res_pos.status_code == 200
        assert res_pos.json()["updated_count"] == 3

        txs_res = await db_session.execute(
            select(Transaction)
            .where(
                Transaction.recurring_template_id == tpl_id,
                Transaction.transaction_date >= date(2027, 1, 1),
                Transaction.transaction_date <= date(2027, 3, 31),
                Transaction.deleted_at.is_(None),
            )
            .order_by(Transaction.transaction_date.asc())
        )
        updated_txs = list(txs_res.scalars().all())
        assert len(updated_txs) == 3
        for tx in updated_txs:
            assert Decimal(str(tx.amount)) == Decimal("-75.00")

    async def test_list_occurrences_and_bulk_update_delete_selected(
        self,
        client: AsyncClient,
        test_user_token: str,
        db_session: AsyncSession,
        test_user_household_id: str,
    ):
        """
        Permet d'entrer à l'intérieur d'une récurrence :
        - Lister toutes ses occurrences
        - Modifier uniquement les occurrences cochées (montant + libellé)
        - Supprimer uniquement les occurrences cochées
        """
        headers = {"Authorization": f"Bearer {test_user_token}"}
        acc = Account(
            household_id=test_user_household_id,
            name="SG Loyer",
            type=AccountType.CHECKING,
            initial_balance=Decimal("2000.00"),
        )
        db_session.add(acc)
        await db_session.commit()
        await db_session.refresh(acc)

        create_res = await client.post(
            "/api/v1/recurring-templates",
            json={
                "name": "Loyer Cherbourg",
                "amount": 420.0,
                "type": "EXPENSE",
                "frequency": "MONTHLY",
                "start_date": "2027-03-05",
                "day_of_month": 5,
                "account_id": acc.id,
            },
            headers=headers,
        )
        assert create_res.status_code == 201
        tpl_id = create_res.json()["id"]

        # 1. Lister toutes les occurrences
        occ_res = await client.get(
            f"/api/v1/recurring-templates/{tpl_id}/occurrences",
            headers=headers,
        )
        assert occ_res.status_code == 200
        occurrences = occ_res.json()
        assert len(occurrences) >= 12
        initial_count = len(occurrences)

        # 2. Modifier 2 occurrences précises
        target_ids = [occurrences[0]["id"], occurrences[1]["id"]]
        upd_res = await client.post(
            f"/api/v1/recurring-templates/{tpl_id}/occurrences/bulk-update",
            json={
                "transaction_ids": target_ids,
                "amount": 450.0,
                "description": "Loyer Cherbourg ajusté",
            },
            headers=headers,
        )
        assert upd_res.status_code == 200
        assert upd_res.json()["updated_count"] == 2

        occ_after_upd = (
            await client.get(
                f"/api/v1/recurring-templates/{tpl_id}/occurrences",
                headers=headers,
            )
        ).json()
        by_id = {o["id"]: o for o in occ_after_upd}
        for tid in target_ids:
            assert float(by_id[tid]["amount"]) == pytest.approx(-450.0)
            assert by_id[tid]["description"] == "Loyer Cherbourg ajusté"
        # La 3e occurrence n'a pas été touchée
        third_id = occurrences[2]["id"]
        assert float(by_id[third_id]["amount"]) == pytest.approx(-420.0)

        # 3. Supprimer 2 occurrences précises
        del_res = await client.post(
            f"/api/v1/recurring-templates/{tpl_id}/occurrences/bulk-delete",
            json={"transaction_ids": target_ids},
            headers=headers,
        )
        assert del_res.status_code == 200
        assert del_res.json()["deleted_count"] == 2

        occ_after_del = (
            await client.get(
                f"/api/v1/recurring-templates/{tpl_id}/occurrences",
                headers=headers,
            )
        ).json()
        assert len(occ_after_del) == initial_count - 2
        remaining_ids = {o["id"] for o in occ_after_del}
        assert target_ids[0] not in remaining_ids
        assert target_ids[1] not in remaining_ids
        assert third_id in remaining_ids
