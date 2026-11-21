FROM node:24-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5 AS build
WORKDIR /build
COPY package.json pnpm-lock.yaml ./
RUN corepack pnpm install --frozen-lockfile --ignore-scripts
COPY scripts/coding-judge.ts scripts/
COPY scripts/judge/ scripts/judge/
COPY src/modules/coding/judge-model.ts src/modules/coding/
COPY public/coding-kit/compare.mjs public/coding-kit/
RUN corepack pnpm exec tsc --target ES2022 --module NodeNext --skipLibCheck --allowJs \
      --outDir /out scripts/coding-judge.ts && \
    mkdir -p /out/node_modules && cp -RL node_modules/postgres /out/node_modules/postgres

FROM docker:29-cli@sha256:34507eb5069d8be82c95dd3b6987d4250fd5fee49b82e2509b7d7a7030740d6d AS cli
FROM node:24-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5
WORKDIR /app
COPY --from=cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=build /out/scripts/ scripts/
COPY --from=build /out/node_modules/ node_modules/
COPY public/coding-kit/compare.mjs public/coding-kit/picojson.h public/coding-kit/adapter.hpp public/coding-kit/InterviewJson.java public/coding-kit/
RUN echo '{"type":"module"}' > package.json
USER node
CMD ["node", "scripts/coding-judge.js"]
