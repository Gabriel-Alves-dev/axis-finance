FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx next build --webpack
ENV NODE_ENV=production DB_PATH=/data/finance.db NODE_NO_WARNINGS=1
VOLUME /data
EXPOSE 3000
CMD ["npx", "next", "start", "-p", "3000"]
