"""Application configuration for MNEMOSYNE."""

from pathlib import Path
from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables and defaults."""

    APP_NAME: str = "MNEMOSYNE"
    APP_VERSION: str = "1.0.0"
    APP_HOST: str = "127.0.0.1"
    APP_PORT: int = 8000

    # Local Ollama endpoint (never cloud)
    OLLAMA_BASE_URL: str = "http://127.0.0.1:11434"

    # Default models
    DEFAULT_CHAT_MODEL: str = "llama3.2:3b"
    DEFAULT_EMBEDDING_MODEL: str = "nomic-embed-text:latest"

    # Storage paths
    BASE_DIR: Path = Path(__file__).resolve().parents[2]
    DATA_DIR: Path = BASE_DIR / "data"

    UPLOAD_MAX_SIZE_MB: int = 100

    # Privacy flags
    ANONYMIZED_TELEMETRY: bool = False
    DO_NOT_TRACK: int = 1

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def sqlite_path(self) -> Path:
        return self.DATA_DIR / "mnemosyne.db"

    @property
    def qdrant_path(self) -> Path:
        return self.DATA_DIR / "qdrant"

    @property
    def uploads_path(self) -> Path:
        return self.DATA_DIR / "uploads"

    @property
    def extracted_path(self) -> Path:
        return self.DATA_DIR / "extracted"

    @property
    def backups_path(self) -> Path:
        return self.DATA_DIR / "backups"

    def ensure_directories(self) -> None:
        """Create required local storage directories."""
        for path in (
            self.DATA_DIR,
            self.qdrant_path,
            self.uploads_path,
            self.extracted_path,
            self.backups_path,
        ):
            path.mkdir(parents=True, exist_ok=True)


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings."""
    settings = Settings()
    settings.ensure_directories()
    return settings
