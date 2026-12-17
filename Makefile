.PHONY: up down clean logs test

# Start the database, run migrations once, then start two API replicas and Nginx.
up:
	docker compose up --build --scale app=2

# Run integration tests in the isolated Compose test profile.
test:
	docker compose --profile test run --build --rm test

# Stop containers but preserve the database volume.
down:
	docker compose down --remove-orphans

# Destructive reset: remove containers and persisted database data.
clean:
	docker compose down --remove-orphans --volumes

logs:
	docker compose logs -f
