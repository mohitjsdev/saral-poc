# Builder image, produces a statically linked binary
FROM golang:1.13.4-alpine3.10 AS node-build
RUN apk update && apk add libstdc++ g++ git

WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
ADD . ./
RUN go mod vendor && \
    rm -rf vendor/github.com/ethereum/go-ethereum/crypto && \
    cp -a "$(go env GOPATH)/pkg/mod/github.com/ethereum/go-ethereum@v1.8.20/crypto" vendor/github.com/ethereum/go-ethereum/crypto && \
    chmod -R 755 vendor/github.com/ethereum/go-ethereum/crypto

WORKDIR /src/cmd/dkgnode
RUN go build -mod=vendor -ldflags "-X github.com/torusresearch/torus-node/version.GitCommit=$(git rev-list -1 HEAD 2>/dev/null || echo local)"

WORKDIR /src/cmd/localdeploy
RUN go build -mod=vendor -o /src/cmd/localdeploy/localdeploy


# final image
FROM alpine:3.9
RUN apk update && apk add ca-certificates --no-cache

RUN mkdir -p /torus
COPY --from=node-build /src/cmd/dkgnode/dkgnode /torus/dkgnode
COPY --from=node-build /src/cmd/localdeploy/localdeploy /torus/localdeploy

ENV GODEBUG=madvdontneed=1

EXPOSE 80 443 1080 6060 8080 18080 26656 26657 26660
VOLUME ["/torus/data", "/root/https"]
CMD ["/torus/dkgnode"]
