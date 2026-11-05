"""应用配置：所有环境变量集中在此，用 pydantic-settings 读取并校验。"""

from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # 通用
    app_name: str = "CityBuddy AI Service"
    environment: str = Field(default="development", alias="NODE_ENV")
    log_level: str = "info"
    api_key: str = Field(default="", alias="AI_SERVICE_API_KEY")

    # 模型
    anthropic_api_key: str = Field(default="", alias="ANTHROPIC_API_KEY")
    ai_model: str = Field(default="claude-sonnet-5", alias="AI_MODEL")
    ai_max_tokens: int = Field(default=4096, alias="AI_MAX_TOKENS")
    ai_timeout_seconds: float = Field(default=60.0, alias="AI_TIMEOUT_SECONDS")
    ai_max_retries: int = 2

    # 缓存
    redis_url: str = Field(default="", alias="REDIS_URL")
    cache_ttl_seconds: int = 900

    # 提示词目录（相对 app/ 的路径）
    prompts_dir: str = "prompts"


@lru_cache
def get_settings() -> Settings:
    """单例：Settings 构造有成本且需要缓存。"""
    return Settings()
