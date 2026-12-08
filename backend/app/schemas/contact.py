from typing import Literal
from pydantic import BaseModel, ConfigDict, Field

ContactCategory = Literal["Family", "Friends", "Work", "Other"]

class ContactCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    voxora_id: str = Field(pattern=r"^@[a-z0-9_]{3,24}$")
    category: ContactCategory = "Other"
    favorite: bool = False
    priority: bool = False
    emergency: bool = False

class ContactUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    category: ContactCategory
    favorite: bool
    priority: bool
    emergency: bool | None = None  # None = leave unchanged (older clients omit it)

class ContactResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    name: str
    voxora_id: str
    category: str
    favorite: bool
    priority: bool
    emergency: bool = False
