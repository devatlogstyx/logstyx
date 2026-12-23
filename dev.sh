#!/bin/bash

set -e
cd "$(dirname "$0")"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

echo -e "${BLUE}╔════════════════════════════════════════╗${NC}"
echo -e "${BLUE}║   Logstyx Development Setup           ║${NC}"
echo -e "${BLUE}╚════════════════════════════════════════╝${NC}"
echo ""

# Check if .env.encrypted exists
if [ ! -f ".env.encrypted" ]; then
    echo -e "${YELLOW}No .env.encrypted found. Creating it with the installer...${NC}"
    echo ""
    # only writes the settings; the installer does not deploy anything with `configure`
    ./install.sh configure
fi

# Infrastructure runs here unless .env.encrypted points to an existing server
env_value() { grep -m1 "^$1=" .env.encrypted | cut -d= -f2- | tr -d '\r' || true; }

is_external() { # is_external MODE_KEY URL_KEY
    [ "$(env_value "$1")" = container ] && return 1
    [ -n "$(env_value "ENC_$2")" ] || [ -n "$(env_value "$2")" ]
}

INFRA=()
DROP_KEYS="PORT|AUTH_WSHOST|CACHE_WSHOST|UTILITY_WSHOST|CORE_WSHOST"
LOCAL_ENV="AUTH_WSHOST=ws://localhost:5001/rpc
UTILITY_WSHOST=ws://localhost:5003/rpc
CORE_WSHOST=ws://localhost:5004/rpc"

use_infra() { # use_infra MODE_KEY URL_KEY CONTAINER LOCAL_URL
    if is_external "$1" "$2"; then
        echo -e "${YELLOW}   ✓ $2 from .env.encrypted (external)${NC}"
        return 0
    fi
    INFRA+=("$3")
    # the installer's URL has the container name in it, which only works inside Docker
    DROP_KEYS="$DROP_KEYS|$2|ENC_$2"
    LOCAL_ENV="$LOCAL_ENV
$2=$4"
}

# Step 1: Start external dependencies
echo -e "${GREEN}[1/6] Starting external dependencies (MongoDB, Redis, RabbitMQ)...${NC}"
use_infra MONGO_MODE MONGODB_HOST logstyx_mongodb mongodb://localhost:27017
use_infra REDIS_MODE REDIS_URL logstyx_redis redis://localhost:6379
use_infra RABBITMQ_MODE AMQP_HOST logstyx_rabbitmq amqp://localhost:5672
if [ ${#INFRA[@]} -gt 0 ]; then
    docker compose -f docker-compose.yml -f docker-compose.local.yml up -d --wait "${INFRA[@]}"
fi

# Step 2: Write each service's .env: .env.encrypted with local ports and hosts
echo -e "${GREEN}[2/6] Writing .env for the microservices...${NC}"
write_env() { # write_env SERVICE PORT
    local file="microservice/$1/src/.env"
    {
        tr -d '\r' < .env.encrypted | grep -Ev "^($DROP_KEYS)="
        printf '\n# Local development (dev.sh)\nPORT=%s\n%s\n' "$2" "$LOCAL_ENV"
    } > "$file"
    echo -e "${YELLOW}   ✓ $file${NC}"
}
write_env auth-service 5001
write_env utility-service 5003
write_env core-service 5004

# Step 3: The frontend only needs its own settings
echo -e "${GREEN}[3/6] Checking the frontend settings...${NC}"
if [ ! -f microservice/frontend/.env ]; then
    cp microservice/frontend/.env.sample microservice/frontend/.env
    echo -e "${YELLOW}   ✓ Created microservice/frontend/.env${NC}"
fi

# Step 4: Check if tmux is available
if command -v tmux &> /dev/null; then
    USE_TMUX=true
    echo -e "${GREEN}[4/6] tmux detected - will use split panes${NC}"
else
    USE_TMUX=false
    echo -e "${YELLOW}[4/6] tmux not found - will run in background${NC}"
    echo -e "${YELLOW}   Install tmux for better experience: brew install tmux (macOS) or apt install tmux (Linux)${NC}"
fi

# Step 5: Start services
echo -e "${GREEN}[5/6] Starting microservices...${NC}"

if [ "$USE_TMUX" = true ]; then
    # Kill existing session if it exists
    tmux kill-session -t logstyx-dev 2>/dev/null || true
    
    # Create new tmux session
    tmux new-session -d -s logstyx-dev -n "services"
    
    # Split into panes
    tmux split-window -h -t logstyx-dev
    tmux split-window -v -t logstyx-dev
    tmux select-pane -t 0
    tmux split-window -v -t logstyx-dev
    tmux select-pane -t 2
    tmux split-window -v -t logstyx-dev
    
    # Run services in each pane
    tmux send-keys -t logstyx-dev:0.0 "cd microservice/auth-service/src && pnpm start:local" C-m
    tmux send-keys -t logstyx-dev:0.1 "cd microservice/core-service/src && pnpm start:local" C-m
    tmux send-keys -t logstyx-dev:0.2 "cd microservice/utility-service/src && pnpm start:local" C-m
    tmux send-keys -t logstyx-dev:0.3 "sleep 3 && node simple-gateway.js --port=5000" C-m
    tmux send-keys -t logstyx-dev:0.4 "cd microservice/frontend && pnpm dev" C-m
    
    echo -e "${GREEN}   ✓ Services started in tmux session 'logstyx-dev'${NC}"
    echo -e "${YELLOW}   → To view: tmux attach -t logstyx-dev${NC}"
    echo -e "${YELLOW}   → To detach: Press Ctrl+B then D${NC}"
    echo -e "${YELLOW}   → To stop all: tmux kill-session -t logstyx-dev${NC}"
else
    # Run in background with nohup
    mkdir -p .logs
    if [ -s .logs/pids ]; then
        echo -e "${RED}   ✗ Services from an earlier run may still be running. Run ./dev-stop.sh first.${NC}"
        exit 1
    fi
    ROOT="$PWD"

    start() { # start NAME DIR COMMAND...
        local name=$1 dir=$2
        shift 2
        echo -e "${YELLOW}   Starting $name...${NC}"
        # exec keeps the pid, so dev-stop.sh stops the process itself and not a wrapper
        (cd "$dir" && exec nohup "$@" > "$ROOT/.logs/$name.log" 2>&1) &
        echo "$!" >> "$ROOT/.logs/pids"
    }

    start auth microservice/auth-service/src node ./cmd/server.js
    start core microservice/core-service/src node ./cmd/server.js
    start utility microservice/utility-service/src node ./cmd/server.js
    sleep 3
    start gateway . node simple-gateway.js --port=5000
    start frontend microservice/frontend node node_modules/vite/bin/vite.js --port 3000

    echo -e "${GREEN}   ✓ Services started in background${NC}"
    echo -e "${YELLOW}   → Logs available in .logs/ directory${NC}"
    echo -e "${YELLOW}   → To stop all: ./dev-stop.sh${NC}"
fi

# Step 6: Summary
sleep 2
echo ""
echo -e "${BLUE}╔════════════════════════════════════════╗${NC}"
echo -e "${BLUE}║   Development Environment Ready! 🚀    ║${NC}"
echo -e "${BLUE}╚════════════════════════════════════════╝${NC}"
echo ""
echo -e "${GREEN}Services:${NC}"
echo -e "  • Auth Service:    http://localhost:5001"
echo -e "  • Core Service:    http://localhost:5004"
echo -e "  • Utility Service: http://localhost:5003"
echo -e "  • Gateway:         http://localhost:5000"
echo -e "  • Frontend:        ${GREEN}http://localhost:5000${NC} ✨"
echo ""
echo -e "${GREEN}External Services:${NC}"
echo -e "  • MongoDB:         localhost:27017"
echo -e "  • Redis:           localhost:6379"
echo -e "  • RabbitMQ:        localhost:5672"
echo -e "  • RabbitMQ Admin:  http://localhost:15672 (guest/guest)"
echo ""

if [ "$USE_TMUX" = true ]; then
    echo -e "${YELLOW}Press any key to attach to tmux session...${NC}"
    read -n 1 -s
    tmux attach -t logstyx-dev
else
    echo -e "${YELLOW}To view logs:${NC} tail -f .logs/*.log"
    echo -e "${YELLOW}To stop all:${NC} ./dev-stop.sh"
fi