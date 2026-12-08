from datetime import datetime
from pydantic import BaseModel, ConfigDict, EmailStr, Field


class RegisterRequest(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str
    totp_code: str | None = None


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    email: EmailStr
    voxora_id: str
    email_verified: bool = False
    totp_enabled: bool = False
    auth_provider: str = "local"


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse


class LoginChallengeResponse(BaseModel):
    requires_2fa: bool = True
    challenge_token: str


class ProfileUpdate(BaseModel):
    name: str = Field(min_length=2, max_length=100)


class PasswordChangeRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class AccountDeleteRequest(BaseModel):
    password: str | None = None
    confirmation: str = Field(min_length=1, max_length=32)


class SessionResponse(BaseModel):
    id: str
    user_agent: str
    ip_address: str
    created_at: datetime
    last_seen_at: datetime
    current: bool


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordConfirmRequest(BaseModel):
    token: str = Field(min_length=16, max_length=256)
    new_password: str = Field(min_length=8, max_length=128)


class EmailVerifyConfirmRequest(BaseModel):
    code: str = Field(pattern=r"^\d{6}$")


class TwoFactorConfirmRequest(BaseModel):
    code: str = Field(min_length=6, max_length=16)


class TwoFactorDisableRequest(BaseModel):
    password: str | None = None
    code: str = Field(min_length=6, max_length=16)


class TwoFactorVerifyLoginRequest(BaseModel):
    challenge_token: str = Field(min_length=16, max_length=2048)
    code: str = Field(min_length=6, max_length=16)


class GoogleAuthRequest(BaseModel):
    credential: str = Field(min_length=16, max_length=4096)
