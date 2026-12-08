#!/usr/bin/env bash
set -euo pipefail

BASE=http://localhost:8787

echo "== Register school A =="
A=$(curl -s -X POST $BASE/api/auth/register-school -H 'Content-Type: application/json' -d '{"schoolName":"School A","adminName":"Admin A","email":"a@test.com","password":"Pass12345!"}')
TOKEN_A=$(echo "$A" | python3 -c "import sys,json;print(json.load(sys.stdin)['token'])")
SLUG_A=$(echo "$A" | python3 -c "import sys,json;print(json.load(sys.stdin)['tenant']['slug'])")

echo "== Register school B =="
B=$(curl -s -X POST $BASE/api/auth/register-school -H 'Content-Type: application/json' -d '{"schoolName":"School B","adminName":"Admin B","email":"b@test.com","password":"Pass12345!"}')
TOKEN_B=$(echo "$B" | python3 -c "import sys,json;print(json.load(sys.stdin)['token'])")
SLUG_B=$(echo "$B" | python3 -c "import sys,json;print(json.load(sys.stdin)['tenant']['slug'])")

echo "== Create student in A =="
STU=$(curl -s -X POST $BASE/api/students -H "Authorization: Bearer $TOKEN_A" -H "X-Tenant-Slug: $SLUG_A" -H 'Content-Type: application/json' -d '{"firstName":"Alice","lastName":"A"}')
STU_ID=$(echo "$STU" | python3 -c "import sys,json;print(json.load(sys.stdin)['id'])")
echo "student=$STU_ID"

echo "== Cross-tenant isolation: B cannot read A student =="
CODE=$(curl -s -o /dev/null -w "%{http_code}" -H "Authorization: Bearer $TOKEN_B" -H "X-Tenant-Slug: $SLUG_B" $BASE/api/students/$STU_ID)
echo "GET student as B -> $CODE"
test "$CODE" = "404"

echo "== Cross-tenant isolation: B list does not include A student =="
LIST=$(curl -s -H "Authorization: Bearer $TOKEN_B" -H "X-Tenant-Slug: $SLUG_B" $BASE/api/students)
COUNT=$(echo "$LIST" | python3 -c "import sys,json;print(len(json.load(sys.stdin)['students']))")
echo "B student count=$COUNT"
test "$COUNT" = "0"

echo "== RBAC: non-platform cannot access platform stats =="
CODE2=$(curl -s -o /dev/null -w "%{http_code}" -H "Authorization: Bearer $TOKEN_A" -H "X-Tenant-Slug: $SLUG_A" $BASE/api/platform/stats)
echo "platform stats as school owner -> $CODE2"
test "$CODE2" = "403"

echo "== All integration tests passed =="