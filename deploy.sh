#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "${SCRIPT_DIR}"

REGISTRY="${REGISTRY:-docker.io/andpra70}"
IMAGE_NAME="${IMAGE_NAME:-labirinth}"
TAG="${TAG:-latest}"
IMAGE_REF="${REGISTRY}/${IMAGE_NAME}:${TAG}"
SERVICE_NAME="${SERVICE_NAME:-labirinth}"

docker build -t "${IMAGE_REF}" -f Dockerfile .
docker push "${IMAGE_REF}"

"${SCRIPT_DIR}/deploy-server.sh" "${SERVICE_NAME}"

printf 'Built and pushed %s; updated service %s\n' "${IMAGE_REF}" "${SERVICE_NAME}"
