FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends poppler-utils tesseract-ocr tesseract-ocr-eng python3 fonts-dejavu-core fonts-noto-core && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --chown=node:node . .
RUN npm install --omit=dev --omit=optional --ignore-scripts && npm run build && mkdir -p /data /imports /datasets && chown node:node /data
USER node
ENV HOST=0.0.0.0 PORT=4173 WORKSPACE_DATA_DIR=/data WORKSPACE_DATASETS_DIR=/datasets
EXPOSE 4173
CMD ["node", "local.mjs"]
