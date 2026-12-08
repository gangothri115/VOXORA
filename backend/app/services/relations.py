"""Who may see/interact with whom. A user may only look up or call another user that is
in a contact relationship with them (either side added the other)."""
from sqlalchemy import and_, or_
from sqlalchemy.orm import Session

from app.models.contact import Contact


def has_contact(db: Session, owner_id: int, other_id: int) -> bool:
    return db.query(Contact.id).filter(
        Contact.owner_id == owner_id, Contact.contact_user_id == other_id
    ).first() is not None


def users_related(db: Session, a: int, b: int) -> bool:
    return db.query(Contact.id).filter(or_(
        and_(Contact.owner_id == a, Contact.contact_user_id == b),
        and_(Contact.owner_id == b, Contact.contact_user_id == a),
    )).first() is not None
