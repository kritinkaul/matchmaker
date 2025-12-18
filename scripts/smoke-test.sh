#!/usr/bin/env bash
#
# smoke-test.sh - End-to-end test for the MatchMaker system
#
# This script:
#   1. Starts all services via Docker Compose
#   2. Waits for the API to be healthy
#   3. Sends test swipes that should create a match
#   4. Verifies the match was created correctly
#
# Usage:
#   ./scripts/smoke-test.sh           # Run test (starts services if needed)
#   SKIP_COMPOSE=1 ./scripts/smoke-test.sh  # Skip docker compose, assume running
#

set -euo pipefail

# ─────────────────────────────────────────────────────────────────────────────
# Configuration
# ─────────────────────────────────────────────────────────────────────────────

API_URL="${API_URL:-http://localhost:3000}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.yml}"
SKIP_COMPOSE="${SKIP_COMPOSE:-0}"
MAX_WAIT_SECONDS=120

# ─────────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────────

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
BOLD='\033[1m'
NC='\033[0m'

log_step() {
    echo -e "\n${GREEN}▶${NC} ${BOLD}$1${NC}"
}

log_info() {
    echo -e "  $1"
}

log_success() {
    echo -e "  ${GREEN}✓${NC} $1"
}

log_error() {
    echo -e "  ${RED}✗${NC} $1"
}

# ─────────────────────────────────────────────────────────────────────────────
# Pre-flight checks
# ─────────────────────────────────────────────────────────────────────────────

if ! command -v curl &> /dev/null; then
    echo "Error: curl is required but not installed."
    exit 1
fi

if ! command -v docker &> /dev/null; then
    echo "Error: docker is required but not installed."
    exit 1
fi

# ─────────────────────────────────────────────────────────────────────────────
# Main
# ─────────────────────────────────────────────────────────────────────────────

echo ""
echo -e "${BOLD}╔════════════════════════════════════════════════════════════════════╗${NC}"
echo -e "${BOLD}║                    MatchMaker Smoke Test                           ║${NC}"
echo -e "${BOLD}╚════════════════════════════════════════════════════════════════════╝${NC}"

# ─────────────────────────────────────────────────────────────────────────────
# Step 1: Start Docker Compose
# ─────────────────────────────────────────────────────────────────────────────

if [[ "$SKIP_COMPOSE" == "0" ]]; then
    log_step "Starting Docker Compose..."
    docker compose -f "$COMPOSE_FILE" up -d --build
    log_success "Containers started"
else
    log_step "Skipping Docker Compose (SKIP_COMPOSE=1)"
fi

# ─────────────────────────────────────────────────────────────────────────────
# Step 2: Wait for API to be healthy
# ─────────────────────────────────────────────────────────────────────────────

log_step "Waiting for API to be ready..."

waited=0
while [[ $waited -lt $MAX_WAIT_SECONDS ]]; do
    # Check if health endpoint returns 200 and shows dependencies connected
    if response=$(curl -sf "$API_URL/health" 2>/dev/null); then
        if echo "$response" | grep -q '"status":"ok"'; then
            log_success "API is healthy"
            log_info "Health response: $response"
            break
        fi
    fi

    waited=$((waited + 2))
    echo -e "  Waiting... (${waited}s / ${MAX_WAIT_SECONDS}s)"
    sleep 2
done

if [[ $waited -ge $MAX_WAIT_SECONDS ]]; then
    log_error "API failed to become healthy after ${MAX_WAIT_SECONDS}s"
    echo ""
    echo "Debug info:"
    docker compose -f "$COMPOSE_FILE" logs --tail=50 api
    exit 1
fi

# ─────────────────────────────────────────────────────────────────────────────
# Step 3: Send test swipes
# ─────────────────────────────────────────────────────────────────────────────

log_step "Sending test swipes..."

# Scenario: alice and bob swipe right on each other (match!)
#           charlie swipes right on alice, alice swipes left (no match)

log_info "alice → bob (right swipe)"
curl -sf -X POST "$API_URL/swipe" \
    -H "Content-Type: application/json" \
    -d '{"userId": "alice", "targetUserId": "bob", "direction": "right"}' | jq -c .
sleep 0.3

log_info "bob → alice (right swipe) — should create match!"
curl -sf -X POST "$API_URL/swipe" \
    -H "Content-Type: application/json" \
    -d '{"userId": "bob", "targetUserId": "alice", "direction": "right"}' | jq -c .
sleep 0.3

log_info "charlie → alice (right swipe)"
curl -sf -X POST "$API_URL/swipe" \
    -H "Content-Type: application/json" \
    -d '{"userId": "charlie", "targetUserId": "alice", "direction": "right"}' | jq -c .
sleep 0.3

log_info "alice → charlie (left swipe) — no match"
curl -sf -X POST "$API_URL/swipe" \
    -H "Content-Type: application/json" \
    -d '{"userId": "alice", "targetUserId": "charlie", "direction": "left"}' | jq -c .

# ─────────────────────────────────────────────────────────────────────────────
# Step 4: Wait for worker to process
# ─────────────────────────────────────────────────────────────────────────────

log_step "Waiting for worker to process events..."
sleep 3
log_success "Events should be processed"

# ─────────────────────────────────────────────────────────────────────────────
# Step 5: Verify matches
# ─────────────────────────────────────────────────────────────────────────────

log_step "Verifying matches..."

alice_matches=$(curl -sf "$API_URL/users/alice/matches")
bob_matches=$(curl -sf "$API_URL/users/bob/matches")
charlie_matches=$(curl -sf "$API_URL/users/charlie/matches")

log_info "alice's matches:   $alice_matches"
log_info "bob's matches:     $bob_matches"
log_info "charlie's matches: $charlie_matches"

# ─────────────────────────────────────────────────────────────────────────────
# Step 6: Assertions
# ─────────────────────────────────────────────────────────────────────────────

echo ""
log_step "Running assertions..."

exit_code=0

# alice should have bob as a match
if echo "$alice_matches" | grep -q '"bob"'; then
    log_success "alice has bob as a match"
else
    log_error "FAILED: alice should have bob as a match"
    exit_code=1
fi

# bob should have alice as a match
if echo "$bob_matches" | grep -q '"alice"'; then
    log_success "bob has alice as a match"
else
    log_error "FAILED: bob should have alice as a match"
    exit_code=1
fi

# charlie should have no matches
if echo "$charlie_matches" | grep -q '"matches":\[\]'; then
    log_success "charlie has no matches (expected)"
else
    log_error "FAILED: charlie should have no matches"
    exit_code=1
fi

# alice should NOT have charlie as a match (she swiped left)
if echo "$alice_matches" | grep -q '"charlie"'; then
    log_error "FAILED: alice should NOT have charlie as a match"
    exit_code=1
else
    log_success "alice does not have charlie as a match (expected)"
fi

# ─────────────────────────────────────────────────────────────────────────────
# Results
# ─────────────────────────────────────────────────────────────────────────────

echo ""
if [[ $exit_code -eq 0 ]]; then
    echo -e "${GREEN}╔════════════════════════════════════════════════════════════════════╗${NC}"
    echo -e "${GREEN}║              All tests passed! 🎉                                  ║${NC}"
    echo -e "${GREEN}╚════════════════════════════════════════════════════════════════════╝${NC}"
else
    echo -e "${RED}╔════════════════════════════════════════════════════════════════════╗${NC}"
    echo -e "${RED}║              Some tests failed                                     ║${NC}"
    echo -e "${RED}╚════════════════════════════════════════════════════════════════════╝${NC}"
fi

echo ""
echo "Commands:"
echo "  View logs:    docker compose logs -f"
echo "  Stop:         docker compose down"
echo "  Clean up:     docker compose down -v"
echo ""

exit $exit_code
