FROM node:22-alpine
# ffmpeg + Schrift: KI-Kennzeichnung in die Reels setzen
RUN apk add --no-cache ffmpeg font-dejavu
WORKDIR /app
COPY server.js ai.js fal.js story.js influencer.js figuren.js passwort.js ./
COPY public ./public
COPY fonts ./fonts
ENV NODE_ENV=production PORT=8080 DATA_DIR=/app/data
RUN mkdir -p /app/data && chown -R node:node /app
USER node
EXPOSE 8080
VOLUME ["/app/data"]
CMD ["node", "--no-warnings", "server.js"]
