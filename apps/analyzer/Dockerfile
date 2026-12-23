FROM python:3.13-slim
WORKDIR /app
COPY pyproject.toml ./
COPY blackbox_analyzer ./blackbox_analyzer
RUN pip install --no-cache-dir . && useradd --system analyzer
USER analyzer
CMD ["python", "-m", "blackbox_analyzer"]
