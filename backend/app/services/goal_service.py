"""
Goal Service

Gère les objectifs d'épargne pour les foyers ET les utilisateurs individuels.
Calcule automatiquement la progression via les transactions.

Règles:
- Objectif personnel: user_id renseigné, household_id NULL
- Objectif de foyer: household_id renseigné, user_id NULL
- Jamais les deux en même temps (contrainte CHECK en DB)
"""
from datetime import date, datetime
from decimal import Decimal
from typing import List, Optional
from dateutil.relativedelta import relativedelta

from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.account import Account
from app.models.goal import Goal
from app.models.transaction import Transaction, TransactionState, TransactionType
from app.models.user import User


class GoalService:
    """
    Service de gestion des objectifs d'épargne

    Fonctionnalités:
    - CRUD objectifs (personnels ou de foyer)
    - Calcul progression automatique
    - Validation business rules
    """

    def __init__(self, db: AsyncSession):
        self.db = db

    async def create_goal(
        self,
        created_by: str,
        name: str,
        target_amount: Optional[float] = None,
        current_amount: Optional[float] = 0,
        monthly_contribution: Optional[float] = None,
        user_id: Optional[str] = None,
        household_id: Optional[str] = None,
        description: Optional[str] = None,
        target_date: Optional[date] = None,
        account_id: Optional[str] = None,
        destination_account_id: Optional[str] = None,
        start_date: Optional[date] = None,
        auto_sync_transactions: bool = True
    ) -> Goal:
        """
        Crée un nouvel objectif d'épargne ou projet

        Args:
            created_by: ID de l'utilisateur créateur
            name: Nom de l'objectif
            target_amount: Montant cible optionnel (None pour épargne continue)
            current_amount: Montant actuel
            monthly_contribution: Montant mensuel prélevé (optionnel)
            user_id: ID utilisateur (si objectif personnel)
            household_id: ID foyer (si objectif partagé)
            description: Description optionnelle
            target_date: Date cible optionnelle
            account_id: Compte source
            destination_account_id: Compte épargne destination
            start_date: Date de première échéance / début
            auto_sync_transactions: Si True, génère automatiquement les échéances prévisionnelles

        Returns:
            Goal créé
        """
        # Validation: SOIT user_id SOIT household_id (exclusif)
        if user_id is None and household_id is None:
            raise ValueError("Vous devez fournir user_id ou household_id")

        if user_id is not None and household_id is not None:
            raise ValueError("Vous devez fournir user_id ou household_id exclusivement, pas les deux")

        # Validation montant cible si fourni
        if target_amount is not None and target_amount <= 0:
            raise ValueError("Le montant cible doit être positif")

        # Créer objectif
        goal = Goal(
            user_id=user_id,
            household_id=household_id,
            created_by=created_by,
            name=name,
            target_amount=Decimal(str(target_amount)) if target_amount is not None else None,
            monthly_contribution=Decimal(str(monthly_contribution)) if monthly_contribution is not None else None,
            description=description,
            target_date=target_date,
            account_id=account_id,
            destination_account_id=destination_account_id,
            current_amount=Decimal(str(current_amount or 0))
        )

        self.db.add(goal)
        await self.db.commit()
        await self.db.refresh(goal)

        # Synchroniser les virements prévisionnels si une contribution mensuelle est définie
        if auto_sync_transactions and goal.monthly_contribution and float(goal.monthly_contribution) > 0:
            await self.sync_goal_transactions(goal, start_date=start_date)

        return goal

    async def get_goal(self, goal_id: str) -> Optional[Goal]:
        """Récupère un objectif par ID"""
        result = await self.db.execute(
            select(Goal).where(Goal.id == goal_id)
        )
        return result.scalar_one_or_none()

    async def list_goals(
        self,
        user_id: Optional[str] = None,
        household_id: Optional[str] = None,
        include_archived: bool = False,
    ) -> List[Goal]:
        """
        Liste les objectifs d'un user OU d'un household (actifs par défaut).
        """
        query = select(Goal)

        if user_id:
            query = query.where(Goal.user_id == user_id)
        elif household_id:
            query = query.where(Goal.household_id == household_id)

        if not include_archived:
            query = query.where(Goal.archived_at.is_(None))

        result = await self.db.execute(query.order_by(Goal.created_at.desc()))
        return list(result.scalars().all())

    async def archive_goal(self, goal: Goal) -> Goal:
        """Archive un objectif uniquement s'il est atteint à 100 %."""
        await self.enrich_goals_with_realized_amounts([goal])
        if not goal.is_completed:
            raise ValueError("Seuls les objectifs atteints à 100 % peuvent être archivés.")
        goal.archived_at = datetime.utcnow()
        await self.db.commit()
        await self.db.refresh(goal)
        await self.enrich_goals_with_realized_amounts([goal])
        return goal

    async def unarchive_goal(self, goal: Goal) -> Goal:
        """Désarchive un objectif."""
        goal.archived_at = None
        await self.db.commit()
        await self.db.refresh(goal)
        await self.enrich_goals_with_realized_amounts([goal])
        return goal

    async def enrich_goals_with_realized_amounts(self, goals: List[Goal]) -> List[Goal]:
        """
        Synchronise à la lecture le `current_amount` des objectifs qui possèdent
        des transactions liées déjà réalisées (`REALIZED`), en 1 seule requête SQL.
        Les objectifs sans transactions réalisées liées conservent leur `current_amount` manuel.
        """
        if not goals:
            return goals

        goal_ids = [g.id for g in goals]
        res = await self.db.execute(
            select(
                Transaction.goal_id,
                func.coalesce(func.sum(func.abs(Transaction.amount)), 0),
            )
            .where(
                Transaction.goal_id.in_(goal_ids),
                Transaction.deleted_at.is_(None),
                Transaction.state == TransactionState.REALIZED,
            )
            .group_by(Transaction.goal_id)
        )
        realized_map = {row[0]: Decimal(str(row[1])) for row in res.all()}

        for goal in goals:
            if goal.id in realized_map:
                goal.current_amount = realized_map[goal.id]

        return goals

    async def update_goal(
        self,
        goal_id: str,
        name: Optional[str] = None,
        target_amount: Optional[float] = None,
        monthly_contribution: Optional[float] = None,
        description: Optional[str] = None,
        target_date: Optional[date] = None,
        account_id: Optional[str] = None,
        destination_account_id: Optional[str] = None,
        update_dict: Optional[dict] = None
    ) -> Goal:
        """
        Met à jour un objectif
        """
        goal = await self.get_goal(goal_id)
        if not goal:
            raise ValueError(f"Objectif {goal_id} introuvable")

        if update_dict is not None:
            if "name" in update_dict and update_dict["name"] is not None:
                goal.name = update_dict["name"]
            if "target_amount" in update_dict:
                val = update_dict["target_amount"]
                goal.target_amount = Decimal(str(val)) if val is not None else None
            if "monthly_contribution" in update_dict:
                val = update_dict["monthly_contribution"]
                goal.monthly_contribution = Decimal(str(val)) if (val is not None and float(val) > 0) else None
            if "description" in update_dict:
                goal.description = update_dict["description"]
            if "target_date" in update_dict:
                goal.target_date = update_dict["target_date"]
            if "account_id" in update_dict:
                goal.account_id = update_dict["account_id"]
            if "destination_account_id" in update_dict:
                goal.destination_account_id = update_dict["destination_account_id"]
        else:
            if name is not None:
                goal.name = name
            if target_amount is not None:
                if target_amount <= 0:
                    raise ValueError("Le montant cible doit être positif")
                goal.target_amount = Decimal(str(target_amount))
            if monthly_contribution is not None:
                goal.monthly_contribution = Decimal(str(monthly_contribution)) if monthly_contribution > 0 else None
            if description is not None:
                goal.description = description
            if target_date is not None:
                goal.target_date = target_date
            if account_id is not None:
                goal.account_id = account_id
            if destination_account_id is not None:
                goal.destination_account_id = destination_account_id

        await self.db.commit()
        await self.db.refresh(goal)

        # Synchroniser automatiquement les virements / transactions prévisionnelles
        await self.sync_goal_transactions(goal)

        return goal

    async def delete_goal(self, goal_id: str) -> None:
        """
        Supprime un objectif et nettoie ses transactions prévisionnelles associées.

        Args:
            goal_id: ID de l'objectif

        Raises:
            ValueError: Si objectif introuvable
        """
        goal = await self.get_goal(goal_id)
        if not goal:
            raise ValueError(f"Objectif {goal_id} introuvable")

        # Supprimer les transactions prévisionnelles non réalisées liées à cet objectif
        stmt = select(Transaction).where(
            Transaction.goal_id == goal_id,
            Transaction.state == TransactionState.PROJECTED
        )
        tx_res = await self.db.execute(stmt)
        for tx in tx_res.scalars().all():
            await self.db.delete(tx)

        await self.db.delete(goal)
        await self.db.commit()

    async def sync_goal_transactions(self, goal: Goal, start_date: Optional[date] = None) -> None:
        """
        Synchronise automatiquement les transactions prévisionnelles (virements/échéances)
        liées à un objectif d'épargne.

        - Respecte scrupuleusement les transactions REALIZED existantes (historique passé).
        - Si monthly_contribution > 0 :
            - Met à jour les transactions PROJECTED existantes (montant, comptes, libellé).
            - Supprime les transactions PROJECTED au-delà de la target_date (si l'horizon est raccourci).
            - Crée les échéances manquantes mois par mois jusqu'à la target_date (ou jusqu'à atteindre target_amount).
        - Si monthly_contribution <= 0 ou None :
            - Supprime les transactions PROJECTED associées.
        """
        # Récupérer household_id
        household_id = goal.household_id
        if not household_id:
            user_stmt = select(User).where(User.id == (goal.user_id or goal.created_by))
            user_res = await self.db.execute(user_stmt)
            user_obj = user_res.scalar_one_or_none()
            if user_obj:
                household_id = user_obj.household_id

        # Récupérer toutes les transactions existantes liées à cet objectif
        stmt = select(Transaction).where(
            Transaction.goal_id == goal.id,
            Transaction.deleted_at.is_(None)
        ).order_by(Transaction.transaction_date.asc())
        tx_res = await self.db.execute(stmt)
        existing_txs = list(tx_res.scalars().all())

        projected_txs = [t for t in existing_txs if t.state == TransactionState.PROJECTED]
        realized_txs = [t for t in existing_txs if t.state == TransactionState.REALIZED]

        monthly = float(goal.monthly_contribution) if goal.monthly_contribution else 0
        if monthly <= 0:
            # Pas de prélèvement mensuel : nettoyer les prévisions futures
            for t in projected_txs:
                await self.db.delete(t)
            await self.db.commit()
            return

        # Déterminer les comptes source et destination
        account_id = goal.account_id
        if not account_id and household_id:
            acc_res = await self.db.execute(
                select(Account).where(
                    Account.household_id == household_id,
                    Account.is_active == "true"
                ).order_by(Account.created_at.asc())
            )
            first_acc = acc_res.scalars().first()
            if first_acc:
                account_id = first_acc.id

        destination_account_id = goal.destination_account_id
        tx_type = TransactionType.TRANSFER if destination_account_id else TransactionType.EXPENSE
        tx_amount = Decimal(str(-abs(monthly)))

        today = date.today()

        # Déterminer la date de fin (horizon)
        if goal.target_date:
            end_date = goal.target_date
        elif goal.target_amount and float(goal.target_amount) > 0:
            rem = max(0.0, float(goal.target_amount) - float(goal.current_amount or 0))
            needed_months = max(1, min(120, int(rem / monthly) + 1))
            end_date = today + relativedelta(months=needed_months)
        else:
            end_date = today + relativedelta(months=12)

        # Déterminer le mois de départ
        if start_date:
            start_cursor = start_date
        elif realized_txs:
            last_realized = max(t.transaction_date for t in realized_txs)
            start_cursor = max(today, last_realized + relativedelta(months=1))
        elif projected_txs:
            min_proj = min(t.transaction_date for t in projected_txs)
            start_cursor = min_proj
        else:
            start_cursor = today

        # Jour du mois par défaut (ex: jour de target_date ou jour de start_cursor, capé à 28)
        day = min(goal.target_date.day if goal.target_date else (start_cursor.day or 1), 28)
        curr = date(start_cursor.year, start_cursor.month, day)
        end_limit = date(end_date.year, end_date.month, day)

        desired_dates = []
        iteration = 0
        while curr <= end_limit and iteration < 240:
            if curr >= today:  # Planifier aujourd'hui et les échéances futures
                desired_dates.append(curr)
            curr = curr + relativedelta(months=1)
            iteration += 1

        desired_keys = {(d.year, d.month): d for d in desired_dates}
        existing_projected_map = {(t.transaction_date.year, t.transaction_date.month): t for t in projected_txs}

        prefix = "Épargne " if tx_type == TransactionType.TRANSFER else ""
        default_notes = "Généré automatiquement par l'objectif d'épargne" if tx_type == TransactionType.TRANSFER else "Généré par le projet d'achat"

        # 1. Mettre à jour les transactions existantes ou supprimer celles hors horizon
        for (y, m), tx in existing_projected_map.items():
            if (y, m) in desired_keys:
                tx.amount = tx_amount
                tx.account_id = account_id
                tx.destination_account_id = destination_account_id if tx_type == TransactionType.TRANSFER else None
                tx.type = tx_type
                # Conserver les libellés de type (1/3) ou personnalisés existants s'ils ne contiennent pas le préfixe erroné
                if not tx.description or tx.description.startswith("Épargne ") or (tx_type != TransactionType.TRANSFER and "Épargne " in tx.description):
                    tx.description = f"{prefix}{goal.name} ({m:02d}/{y})"
                tx.notes = default_notes
            else:
                # La date de cette transaction projetée est au-delà du nouvel horizon (ou dans le passé)
                await self.db.delete(tx)

        # 2. Créer les transactions manquantes pour les mois souhaités
        for (y, m), due_date in desired_keys.items():
            if (y, m) not in existing_projected_map:
                state = TransactionState.PROJECTED if due_date > today else TransactionState.PENDING
                new_tx = Transaction(
                    household_id=household_id,
                    account_id=account_id,
                    destination_account_id=destination_account_id if tx_type == TransactionType.TRANSFER else None,
                    goal_id=goal.id,
                    amount=tx_amount,
                    transaction_date=due_date,
                    type=tx_type,
                    state=state,
                    description=f"{prefix}{goal.name} ({m:02d}/{y})",
                    notes=default_notes
                )
                self.db.add(new_tx)

        await self.db.commit()

    async def calculate_progress(self, goal_id: str) -> Goal:
        """
        Calcule la progression d'un objectif via les transactions

        Logique:
        - Somme des INCOME REALIZED du household
        - Exclus les EXPENSE
        - Met à jour current_amount

        Args:
            goal_id: ID de l'objectif

        Returns:
            Goal avec progression mise à jour

        Raises:
            ValueError: Si objectif introuvable
        """
        goal = await self.get_goal(goal_id)
        if not goal:
            raise ValueError(f"Objectif {goal_id} introuvable")

        # Calculer total des revenus réalisés depuis création de l'objectif
        result = await self.db.execute(
            select(func.sum(Transaction.amount))
            .where(
                and_(
                    Transaction.household_id == goal.household_id,
                    Transaction.state == TransactionState.REALIZED,
                    Transaction.transaction_date >= goal.created_at.date()
                )
            )
        )

        total_income = result.scalar() or Decimal("0")

        # Mettre à jour montant actuel
        goal.current_amount = max(Decimal("0"), total_income)

        await self.db.commit()
        await self.db.refresh(goal)

        return goal

    async def update_contribution(
        self,
        goal_id: str,
        amount: float
    ) -> Goal:
        """
        Ajoute une contribution manuelle à un objectif

        Args:
            goal_id: ID de l'objectif
            amount: Montant à ajouter (peut être négatif pour retrait)

        Returns:
            Goal mis à jour

        Raises:
            ValueError: Si objectif introuvable ou montant invalide
        """
        goal = await self.get_goal(goal_id)
        if not goal:
            raise ValueError(f"Objectif {goal_id} introuvable")

        # Ajouter contribution
        new_amount = goal.current_amount + Decimal(str(amount))

        # Empêcher montant négatif
        if new_amount < 0:
            raise ValueError("Le montant actuel ne peut pas être négatif")

        goal.current_amount = new_amount

        await self.db.commit()
        await self.db.refresh(goal)

        return goal

    async def set_contribution(
        self,
        goal_id: str,
        amount: float,
        user_id: str,
        household_id: Optional[str] = None
    ) -> Goal:
        """
        Définit le montant actuel d'un objectif (remplace au lieu d'ajouter)

        Args:
            goal_id: ID de l'objectif
            amount: Nouveau montant actuel
            user_id: ID de l'utilisateur (pour validation)
            household_id: ID du foyer (pour validation)

        Returns:
            Goal mis à jour

        Raises:
            ValueError: Si objectif introuvable ou montant invalide
        """
        goal = await self.get_goal(goal_id)
        if not goal:
            raise ValueError(f"Objectif {goal_id} introuvable")

        amount_decimal = Decimal(str(amount))

        # Empêcher montant négatif
        if amount_decimal < 0:
            raise ValueError("Le montant actuel ne peut pas être négatif")

        # Plafonner au target_amount pour éviter dépassement
        if amount_decimal > goal.target_amount:
            amount_decimal = goal.target_amount

        # Déterminer si c'est un objectif foyer
        is_household_goal = goal.household_id is not None

        # Validation du solde disponible
        is_valid, error_msg = await self.validate_contribution_amount(
            user_id=user_id,
            household_id=household_id,
            new_amount=amount_decimal,
            is_household_goal=is_household_goal,
            goal_id=goal_id
        )

        if not is_valid:
            raise ValueError(error_msg)

        goal.current_amount = amount_decimal

        await self.db.commit()
        await self.db.refresh(goal)

        return goal

    async def get_available_balance(
        self,
        user_id: str,
        household_id: Optional[str] = None,
        is_household_goal: bool = False
    ) -> Decimal:
        """
        Calcule le solde disponible pour les objectifs

        - Objectif personnel: somme des soldes réels des comptes de l'utilisateur
          (fallback sur les comptes actifs du foyer si original_owner_user_id n'est pas encore renseigné)
        - Objectif foyer: somme des soldes réels des comptes actifs du household (les deux partenaires)
        """
        from app.services.account_service import AccountService

        if is_household_goal and household_id:
            # Objectif foyer: somme des comptes actifs du household (couple)
            accounts_result = await self.db.execute(
                select(Account).where(
                    Account.household_id == household_id,
                    Account.is_active == "true"
                )
            )
            accounts = list(accounts_result.scalars().all())
        else:
            # Objectif personnel: comptes dont l'utilisateur est propriétaire
            accounts_result = await self.db.execute(
                select(Account).where(
                    Account.original_owner_user_id == user_id,
                    Account.is_active == "true"
                )
            )
            accounts = list(accounts_result.scalars().all())

            # Fallback pour les comptes historiques créés avant le peuplement de original_owner_user_id
            if not accounts and household_id:
                fallback_result = await self.db.execute(
                    select(Account).where(
                        Account.household_id == household_id,
                        Account.original_owner_user_id.is_(None),
                        Account.is_active == "true"
                    )
                )
                accounts = list(fallback_result.scalars().all())

        if not accounts:
            return Decimal("0")

        balances = await AccountService.calculate_balances_batch(db=self.db, accounts=accounts)
        return sum(balances.values(), Decimal("0"))

    async def get_allocated_amount(
        self,
        user_id: str,
        household_id: Optional[str] = None,
        exclude_goal_id: Optional[str] = None
    ) -> Decimal:
        """
        Calcule le montant déjà alloué aux objectifs

        Somme des current_amount de tous les objectifs (personnels + foyer si applicable)

        Args:
            user_id: ID de l'utilisateur
            household_id: ID du foyer (optionnel)
            exclude_goal_id: ID d'un objectif à exclure (pour modification)

        Returns:
            Montant total alloué
        """
        # Objectifs personnels
        query_personal = select(func.sum(Goal.current_amount)).where(Goal.user_id == user_id)
        if exclude_goal_id:
            query_personal = query_personal.where(Goal.id != exclude_goal_id)

        result_personal = await self.db.execute(query_personal)
        allocated_personal = result_personal.scalar() or Decimal("0")

        # Objectifs de foyer (si en couple)
        allocated_household = Decimal("0")
        if household_id:
            query_household = select(func.sum(Goal.current_amount)).where(Goal.household_id == household_id)
            if exclude_goal_id:
                query_household = query_household.where(Goal.id != exclude_goal_id)

            result_household = await self.db.execute(query_household)
            allocated_household = result_household.scalar() or Decimal("0")

        return allocated_personal + allocated_household

    async def validate_contribution_amount(
        self,
        user_id: str,
        household_id: Optional[str],
        new_amount: Decimal,
        is_household_goal: bool = False,
        goal_id: Optional[str] = None
    ) -> tuple[bool, str]:
        """
        Valide qu'un montant de contribution ne dépasse pas le solde disponible

        Args:
            user_id: ID de l'utilisateur
            household_id: ID du foyer (si applicable)
            new_amount: Nouveau montant à allouer
            is_household_goal: True si c'est un objectif foyer
            goal_id: ID de l'objectif en cours de modification (pour exclure de la somme)

        Returns:
            Tuple (is_valid, error_message)
        """
        available_balance = await self.get_available_balance(user_id, household_id, is_household_goal)
        allocated_amount = await self.get_allocated_amount(user_id, household_id, goal_id)

        # Calculer ce qui reste
        remaining_balance = available_balance - allocated_amount

        if new_amount > remaining_balance:
            return False, f"Solde insuffisant. Disponible: {remaining_balance}€, Demandé: {new_amount}€"

        return True, ""

    async def get_goal_transactions(self, goal_id: str) -> List[Transaction]:
        """
        Récupère toutes les transactions (passées et futures) liées à un objectif
        """
        result = await self.db.execute(
            select(Transaction)
            .where(
                and_(
                    Transaction.goal_id == goal_id,
                    Transaction.deleted_at.is_(None)
                )
            )
            .order_by(Transaction.transaction_date.desc())
        )
        return list(result.scalars().all())
