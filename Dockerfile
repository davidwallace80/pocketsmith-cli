
FROM node:20.13.1-alpine
#ENV LOG_LEVEL=3
WORKDIR /app
COPY ./dist/index.js .
CMD ["node", "index.js"]