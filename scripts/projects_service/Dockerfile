FROM python:3.12-slim

WORKDIR /app

COPY requirements.txt /app/scripts/projects_service/requirements.txt
RUN pip install --no-cache-dir -r /app/scripts/projects_service/requirements.txt

COPY . /app/scripts/projects_service

ENV PROJECTS_ENV=production
ENV PORT=8001

EXPOSE 8001

CMD ["sh", "-c", "uvicorn scripts.projects_service.app:app --host 0.0.0.0 --port ${PORT:-8001}"]
