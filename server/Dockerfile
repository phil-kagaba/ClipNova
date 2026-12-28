FROM node:22-bookworm-slim
# System ffmpeg (with libass for subtitle burn-in) + fonts for caption rendering
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu fonts-liberation fontconfig \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json* ./
COPY server/package.json server/
RUN npm install --omit=dev -w server --include-workspace-root=false
COPY server/ server/
WORKDIR /app/server
ENV NODE_ENV=production FFMPEG_PATH=/usr/bin/ffmpeg FFPROBE_PATH=/usr/bin/ffprobe
EXPOSE 4000
CMD ["node", "src/index.js"]
