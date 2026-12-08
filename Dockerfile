FROM node:22-alpine
WORKDIR /app
COPY schema ./schema
COPY shared ./shared
COPY services ./services
COPY gateway ./gateway
COPY startDocMesh.ts ./startDocMesh.ts
EXPOSE 5000 5001 5002 5003 5004
CMD ["node", "--no-warnings", "--experimental-strip-types", "startDocMesh.ts"]
