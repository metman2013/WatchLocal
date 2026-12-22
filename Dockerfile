FROM python:3.13-slim
WORKDIR /app
COPY watchlocal ./watchlocal
ENV PYTHONUNBUFFERED=1 WATCHLOCAL_DATA=/data WATCHLOCAL_INBOX=/inbox
EXPOSE 8080
CMD ["python", "-m", "watchlocal.server"]
