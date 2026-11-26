from typing import Any
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.crud.base import CRUDBase
from app.models.reference_data import Region
from app.models.users import Role, User
from app.schemas.users import UserCreate, UserUpdate

role_crud = CRUDBase(Role)  # read-only via the API; no create/update schema needed


async def _check_geo_region(db: AsyncSession, geo_id: UUID | None, region_id: UUID | None) -> None:
    """A user's optional home Region must sit under their Geo (both optional,
    but a Region needs a Geo)."""
    if region_id is None:
        return
    if geo_id is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Select a Geo before choosing a Region.")
    region = await db.get(Region, region_id)
    if region is None or region.geo_id != geo_id:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, detail="The selected Region does not belong to the selected Geo."
        )


class UserCRUD(CRUDBase[User, UserCreate, UserUpdate]):
    async def create(self, db: AsyncSession, obj_in: UserCreate, **kwargs: Any) -> User:
        await _check_geo_region(db, obj_in.geo_id, obj_in.region_id)
        return await super().create(db, obj_in, **kwargs)

    async def update(self, db: AsyncSession, db_obj: User, obj_in: UserUpdate, **kwargs: Any) -> User:
        fields = obj_in.model_fields_set
        geo_id = obj_in.geo_id if "geo_id" in fields else db_obj.geo_id
        region_id = obj_in.region_id if "region_id" in fields else db_obj.region_id
        await _check_geo_region(db, geo_id, region_id)
        return await super().update(db, db_obj, obj_in, **kwargs)


user_crud = UserCRUD(User)
