# Bot de Figurinhas com Áudio para WhatsApp
FROM node:22-slim

# ffmpeg converte o vídeo em figurinha e o áudio em Opus.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    AUTH_DIR=/data/auth

WORKDIR /app

# Só as dependências de produção, exatamente as do package-lock.json.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY src ./src

# Pasta da sessão do WhatsApp, gravável pelo usuário "node" (não-root, já existe na imagem).
RUN mkdir -p /data/auth && chown -R node:node /data
USER node

# Monte um volume aqui para não perder a sessão ao recriar o container.
VOLUME ["/data/auth"]

CMD ["node", "src/index.js"]
