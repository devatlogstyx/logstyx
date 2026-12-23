#!/bin/bash

cd "$(dirname "$0")" || exit 1

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

echo -e "${YELLOW}Stopping Logstyx development environment...${NC}"
echo ""

# Stop tmux session if it exists
if tmux has-session -t logstyx-dev 2>/dev/null; then
    echo -e "${GREEN}✓ Stopping tmux session${NC}"
    tmux kill-session -t logstyx-dev
fi

# Stop background processes
echo -e "${GREEN}✓ Stopping background services${NC}"
if [ -f .logs/pids ]; then
    while read -r pid; do
        kill "$pid" 2>/dev/null || true
    done < .logs/pids
    rm -f .logs/pids
fi

# Stop Docker services
echo -e "${GREEN}✓ Stopping Docker services (MongoDB, Redis, RabbitMQ)${NC}"
docker compose -f docker-compose.yml -f docker-compose.local.yml stop logstyx_mongodb logstyx_redis logstyx_rabbitmq

echo ""
echo -e "${GREEN}Development environment stopped!${NC}"
echo ""
echo -e "${YELLOW}To restart:${NC} ./dev.sh"
echo -e "${YELLOW}To stop Docker completely:${NC} docker compose -f docker-compose.yml -f docker-compose.local.yml down"