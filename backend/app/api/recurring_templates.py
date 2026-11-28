"""
Recurring Templates API Endpoints

API pour gérer les templates de transactions récurrentes.
"""
from datetime import datetime
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.database import get_db
from app.models import Account, Category, Transaction
from app.models.user import User
from app.schemas.recurring_template import (
    BulkCancelRequest,
    BulkOccurrencesDeleteRequest,
    BulkOccurrencesUpdateRequest,
    BulkUpdateRequest,
    RecurringTemplateCreate,
    RecurringTemplateResponse,
    RecurringTemplateUpdate,
)
from app.schemas.transaction import TransactionResponse
from app.services.recurring_template_service import RecurringTemplateService
from app.services.transaction_service import TransactionService

router = APIRouter(prefix="/api/v1/recurring-templates", tags=["recurring-templates"])


@router.post("", response_model=RecurringTemplateResponse, status_code=status.HTTP_201_CREATED)
async def create_recurring_template(
    template_data: RecurringTemplateCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Créer un template récurrent qui génère automatiquement toutes les transactions sur 12 mois"""
    template = await RecurringTemplateService.create_template(
        db=db,
        household_id=current_user.household_id,
        data=template_data.model_dump()
    )
    return template


@router.get("", response_model=List[RecurringTemplateResponse])
async def list_recurring_templates(
    include_inactive: bool = True,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Lister tous les templates récurrents"""
    templates = await RecurringTemplateService.get_all_templates(
        db=db,
        household_id=current_user.household_id,
        include_inactive=include_inactive
    )
    return templates


@router.get("/{template_id}", response_model=RecurringTemplateResponse)
async def get_recurring_template(
    template_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Récupérer un template récurrent par ID"""
    template = await RecurringTemplateService.get_template(
        db=db,
        template_id=template_id,
        household_id=current_user.household_id
    )

    if not template:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Recurring template not found"
        )

    return template


@router.patch("/{template_id}", response_model=RecurringTemplateResponse)
async def update_recurring_template(
    template_id: str,
    template_data: RecurringTemplateUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Mettre à jour un template récurrent"""
    try:
        template = await RecurringTemplateService.update_template(
            db=db,
            template_id=template_id,
            household_id=current_user.household_id,
            data=template_data.model_dump(exclude_unset=True)
        )
        return template
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(e)
        )


@router.delete("/{template_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_recurring_template(
    template_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Supprimer un template récurrent"""
    try:
        await RecurringTemplateService.delete_template(
            db=db,
            template_id=template_id,
            household_id=current_user.household_id
        )
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(e)
        )


@router.post("/{template_id}/bulk-cancel", status_code=status.HTTP_200_OK)
async def bulk_cancel_occurrences(
    template_id: str,
    cancel_request: BulkCancelRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Annuler (supprimer) toutes les transactions futures d'un template sur une période.
    Utile pour annuler une récurrence temporairement (ex: vacances).
    """
    # Vérifier que le template existe et appartient au household
    template = await RecurringTemplateService.get_template(
        db=db,
        template_id=template_id,
        household_id=current_user.household_id
    )

    if not template:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Recurring template not found"
        )

    # Récupérer toutes les transactions liées à ce template sur la période (isolé par foyer)
    result = await db.execute(
        select(Transaction).where(
            Transaction.household_id == current_user.household_id,
            Transaction.recurring_template_id == template_id,
            Transaction.transaction_date >= cancel_request.start_date,
            Transaction.transaction_date <= cancel_request.end_date,
            Transaction.deleted_at.is_(None)
        )
    )

    transactions = list(result.scalars().all())
    deleted_count = 0

    # Soft delete de toutes ces transactions
    now = datetime.utcnow()
    for transaction in transactions:
        transaction.deleted_at = now
        deleted_count += 1

    await db.commit()

    return {
        "message": f"Cancelled {deleted_count} occurrences",
        "deleted_count": deleted_count
    }


@router.post("/{template_id}/bulk-update", status_code=status.HTTP_200_OK)
async def bulk_update_occurrences(
    template_id: str,
    update_request: BulkUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Modifier le montant de toutes les transactions d'un template sur une période.
    Normalise automatiquement le signe selon le type (EXPENSE/TRANSFER négatif, INCOME positif).
    """
    template = await RecurringTemplateService.get_template(
        db=db,
        template_id=template_id,
        household_id=current_user.household_id
    )

    if not template:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Recurring template not found"
        )

    result = await db.execute(
        select(Transaction).where(
            Transaction.household_id == current_user.household_id,
            Transaction.recurring_template_id == template_id,
            Transaction.transaction_date >= update_request.start_date,
            Transaction.transaction_date <= update_request.end_date,
            Transaction.deleted_at.is_(None)
        )
    )

    transactions = list(result.scalars().all())
    updated_count = 0

    for transaction in transactions:
        transaction.amount = TransactionService._normalize_amount_sign(
            transaction.type, update_request.amount
        )
        updated_count += 1

    await db.commit()

    return {
        "message": f"Updated {updated_count} occurrences",
        "updated_count": updated_count,
        "new_amount": float(update_request.amount)
    }


@router.get("/{template_id}/occurrences", response_model=List[TransactionResponse])
async def list_template_occurrences(
    template_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Lister toutes les occurrences (passées et futures) d'un modèle récurrent."""
    template = await RecurringTemplateService.get_template(
        db=db,
        template_id=template_id,
        household_id=current_user.household_id,
    )
    if not template:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Recurring template not found",
        )

    result = await db.execute(
        select(Transaction)
        .where(
            Transaction.household_id == current_user.household_id,
            Transaction.recurring_template_id == template_id,
            Transaction.deleted_at.is_(None),
        )
        .order_by(Transaction.transaction_date.asc())
    )
    txs = list(result.scalars().all())

    # Enrichir avec les noms de comptes/catégories en 2 requêtes
    acc_res = await db.execute(
        select(Account.id, Account.name).where(
            Account.household_id == current_user.household_id
        )
    )
    acc_map = {row[0]: row[1] for row in acc_res.all()}

    cat_res = await db.execute(
        select(Category.id, Category.name).where(
            Category.household_id == current_user.household_id
        )
    )
    cat_map = {row[0]: row[1] for row in cat_res.all()}

    responses: List[TransactionResponse] = []
    for tx in txs:
        resp = TransactionResponse.model_validate(tx)
        resp.account_name = acc_map.get(tx.account_id)
        if tx.destination_account_id:
            resp.destination_account_name = acc_map.get(tx.destination_account_id)
        if tx.category_id:
            resp.category_name = cat_map.get(tx.category_id)
        responses.append(resp)

    return responses


@router.post("/{template_id}/occurrences/bulk-update", status_code=status.HTTP_200_OK)
async def bulk_update_selected_occurrences(
    template_id: str,
    payload: BulkOccurrencesUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Modifier en masse une sélection précise d'occurrences d'un modèle récurrent."""
    template = await RecurringTemplateService.get_template(
        db=db,
        template_id=template_id,
        household_id=current_user.household_id,
    )
    if not template:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Recurring template not found",
        )

    result = await db.execute(
        select(Transaction).where(
            Transaction.household_id == current_user.household_id,
            Transaction.recurring_template_id == template_id,
            Transaction.id.in_(payload.transaction_ids),
            Transaction.deleted_at.is_(None),
        )
    )
    transactions = list(result.scalars().all())
    updated_count = 0

    for tx in transactions:
        if payload.amount is not None:
            tx.amount = TransactionService._normalize_amount_sign(tx.type, payload.amount)
        if payload.description is not None:
            tx.description = payload.description.strip()
        if payload.account_id is not None:
            tx.account_id = payload.account_id
        if payload.category_id is not None:
            tx.category_id = payload.category_id or None
        updated_count += 1

    await db.commit()

    return {
        "message": f"Updated {updated_count} occurrences",
        "updated_count": updated_count,
    }


@router.post("/{template_id}/occurrences/bulk-delete", status_code=status.HTTP_200_OK)
async def bulk_delete_selected_occurrences(
    template_id: str,
    payload: BulkOccurrencesDeleteRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Supprimer (corbeille) en masse une sélection précise d'occurrences d'un modèle récurrent."""
    template = await RecurringTemplateService.get_template(
        db=db,
        template_id=template_id,
        household_id=current_user.household_id,
    )
    if not template:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Recurring template not found",
        )

    result = await db.execute(
        select(Transaction).where(
            Transaction.household_id == current_user.household_id,
            Transaction.recurring_template_id == template_id,
            Transaction.id.in_(payload.transaction_ids),
            Transaction.deleted_at.is_(None),
        )
    )
    transactions = list(result.scalars().all())
    now = datetime.utcnow()
    deleted_count = 0

    for tx in transactions:
        tx.deleted_at = now
        deleted_count += 1

    await db.commit()

    return {
        "message": f"Deleted {deleted_count} occurrences",
        "deleted_count": deleted_count,
    }
