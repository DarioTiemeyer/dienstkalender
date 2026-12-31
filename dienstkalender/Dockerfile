FROM alpine:3.22
RUN apk add --no-cache python3 tailscale ca-certificates
COPY server.py /app/server.py
COPY web /app/web
WORKDIR /app
CMD ["python3", "-u", "/app/server.py"]
