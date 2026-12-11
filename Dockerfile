FROM node:22-trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 python3-venv ffmpeg ca-certificates libgomp1 fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY scripts/scanner-requirements.txt /tmp/scanner-requirements.txt
RUN python3 -m venv /opt/scanner \
    && /opt/scanner/bin/pip install --no-cache-dir -r /tmp/scanner-requirements.txt
COPY server ./server
COPY public ./public
COPY roku ./roku
COPY assets ./assets
COPY scripts/elevenlabs-config.js scripts/start-censor.js scripts/local-scan-worker.py scripts/setup-local-scanner.py scripts/violence-context.py scripts/clip-model-LICENSE.txt ./scripts/
RUN /opt/scanner/bin/python scripts/setup-local-scanner.py && mkdir -p /app/data /app/media
ENV CENSOR_PYTHON=/opt/scanner/bin/python PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
EXPOSE 8791
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
  CMD node -e "fetch('http://127.0.0.1:8791/api/server/status').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "scripts/start-censor.js"]
