from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.contact import Contact
from app.models.user import User
from app.routes.auth import get_current_user
from app.schemas.contact import ContactCreate, ContactResponse, ContactUpdate

router = APIRouter(prefix="/api/contacts", tags=["Contacts"])


def serialize_contact(contact: Contact, voxora_id: str) -> dict:
    return {
        "id": contact.id,
        "user_id": contact.contact_user_id,
        "name": contact.name,
        "voxora_id": voxora_id,
        "category": contact.category,
        "favorite": contact.favorite,
        "priority": contact.priority,
        "emergency": contact.emergency,
    }


@router.get("", response_model=list[ContactResponse])
def list_contacts(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    rows = (
        db.query(Contact, User.voxora_id)
        .join(User, Contact.contact_user_id == User.id)
        .filter(Contact.owner_id == current_user.id)
        .order_by(Contact.created_at.desc(), Contact.id.desc())
        .all()
    )
    return [serialize_contact(contact, voxora_id) for contact, voxora_id in rows]


@router.post("", response_model=ContactResponse, status_code=status.HTTP_201_CREATED)
def create_contact(
    data: ContactCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    target = db.query(User).filter(
        User.voxora_id == data.voxora_id,
        User.is_active.is_(True),
    ).first()

    if not target:
        raise HTTPException(status_code=404, detail="VOXORA ID not found")

    if target.id == current_user.id:
        raise HTTPException(status_code=400, detail="You cannot add yourself as a contact")

    existing = db.query(Contact).filter(
        Contact.owner_id == current_user.id,
        Contact.contact_user_id == target.id,
    ).first()

    if existing:
        raise HTTPException(status_code=409, detail="This user is already in your contacts")

    contact = Contact(
        owner_id=current_user.id,
        contact_user_id=target.id,
        name=data.name.strip(),
        category=data.category,
        favorite=data.favorite,
        priority=data.priority,
        emergency=data.emergency,
    )
    db.add(contact)

    try:
        db.commit()
        db.refresh(contact)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="This user is already in your contacts")

    return serialize_contact(contact, target.voxora_id)


@router.put("/{contact_id}", response_model=ContactResponse)
def update_contact(
    contact_id: int,
    data: ContactUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    row = (
        db.query(Contact, User.voxora_id)
        .join(User, Contact.contact_user_id == User.id)
        .filter(
            Contact.id == contact_id,
            Contact.owner_id == current_user.id,
        )
        .first()
    )

    if not row:
        raise HTTPException(status_code=404, detail="Contact not found")

    contact, voxora_id = row
    contact.name = data.name.strip()
    contact.category = data.category
    contact.favorite = data.favorite
    contact.priority = data.priority
    if data.emergency is not None:
        contact.emergency = data.emergency

    db.commit()
    db.refresh(contact)
    return serialize_contact(contact, voxora_id)


@router.delete("/{contact_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_contact(
    contact_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    contact = db.query(Contact).filter(
        Contact.id == contact_id,
        Contact.owner_id == current_user.id,
    ).first()

    if not contact:
        raise HTTPException(status_code=404, detail="Contact not found")

    db.delete(contact)
    db.commit()
    return None
