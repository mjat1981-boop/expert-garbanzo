FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
COPY public ./public
COPY personas ./personas
RUN npm run build
EXPOSE 3000
CMD ["npm", "start"]
