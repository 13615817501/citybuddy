"""应用配置：所有环境变量集中在此，用 pydantic-settings 读取并校验。"""

from functools import lru_cache

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

#: 各家 embedding 模型实际支持的维度。
#: 维度必须与模型输出**和**数据库 `vector(N)` 列三者一致，否则整条 dense 通道作废。
SUPPORTED_EMBEDDING_DIMS = frozenset({256, 512, 768, 1024, 1536, 3072})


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

    # 模型（OpenAI 兼容接口：OpenAI / MiniMax / 通义 / vLLM …）
    #:
    #: **变量名带厂商前缀**（`OPENAI_*`），与下面 embedding 那套同风格：
    #: 一眼能看出「这个端点是谁的」，换供应商只改这三个变量。
    openai_api_key: str = Field(default="", alias="OPENAI_API_KEY")
    openai_model: str = Field(default="gpt-4o-mini", alias="OPENAI_MODEL")
    #: LLM 接口地址（OpenAI 兼容的 `/v1` 根路径，不含 `/chat/completions`）。
    #:
    #: SDK 自己也会读 `OPENAI_BASE_URL` 环境变量 —— 但我们**显式传进去**，
    #: 所以「谁的 shell 里跑就调谁的网关」这件事不会发生（显式参数优先于环境变量）。
    openai_base_url: str = Field(default="https://api.openai.com/v1", alias="OPENAI_BASE_URL")
    ai_max_tokens: int = Field(default=4096, alias="AI_MAX_TOKENS")
    ai_timeout_seconds: float = Field(default=60.0, alias="AI_TIMEOUT_SECONDS")
    ai_max_retries: int = 2

    # 向量化（OpenAI 兼容接口，换供应商只改 base_url / api_key / model）
    embedding_provider: str = Field(default="dashscope", alias="EMBEDDING_PROVIDER")
    embedding_base_url: str = Field(
        default="https://dashscope.aliyuncs.com/compatible-mode/v1",
        alias="EMBEDDING_BASE_URL",
    )
    embedding_api_key: str = Field(default="", alias="EMBEDDING_API_KEY")
    embedding_model: str = Field(default="text-embedding-v3", alias="EMBEDDING_MODEL")
    #: 单次请求最多向量化多少条。
    #:
    #: **这是供应商的限制，不是我们 API 的限制** —— 通义系 `text-embedding-v3`
    #: 一次最多 10 条，超了上游直接 400。服务内部按这个大小切片，
    #: 调用方（活动发布、回填脚本）不必知道每个供应商的上限是多少。
    #: 换供应商只改这个变量。
    embedding_batch_size: int = Field(default=10, alias="EMBEDDING_BATCH_SIZE")
    embedding_dim: int = Field(default=1024, alias="EMBEDDING_DIM")
    embedding_timeout_seconds: float = Field(default=10.0, alias="EMBEDDING_TIMEOUT_SECONDS")

    @field_validator("embedding_dim")
    @classmethod
    def _validate_embedding_dim(cls, value: int) -> int:
        """维度必须在已知模型维度集合内。

        维度写错时启动即失败，好过运行期把错维度的向量写进 `vector(N)` 列
        —— 后者会让 pgvector 的余弦距离彻底失真，且不会报错，只会让召回悄悄变差。
        """
        if value not in SUPPORTED_EMBEDDING_DIMS:
            raise ValueError(
                f"EMBEDDING_DIM 必须是 {sorted(SUPPORTED_EMBEDDING_DIMS)} 之一，当前为 {value}"
            )
        return value

    @field_validator("embedding_base_url")
    @classmethod
    def _validate_embedding_base_url(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("EMBEDDING_BASE_URL 不能为空")
        return value.rstrip("/")

    @field_validator("openai_base_url")
    @classmethod
    def _validate_openai_base_url(cls, value: str) -> str:
        """端点不能为空，且**不带结尾斜杠** ——
        SDK 会自己拼 `/chat/completions`，多一个斜杠就变成 `//chat/completions`。
        """
        if not value.strip():
            raise ValueError("OPENAI_BASE_URL 不能为空")
        return value.rstrip("/")

    # 缓存
    redis_url: str = Field(default="", alias="REDIS_URL")
    cache_ttl_seconds: int = 900

    # 提示词目录（相对 app/ 的路径）
    prompts_dir: str = "prompts"


@lru_cache
def get_settings() -> Settings:
    """单例：Settings 构造有成本且需要缓存。"""
    return Settings()
