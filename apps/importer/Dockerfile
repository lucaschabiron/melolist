FROM postgres:18-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates lbzip2 && rm -rf /var/lib/apt/lists/*
COPY --chown=postgres:postgres apps/importer/hybrid /import
USER postgres
ENTRYPOINT ["bash", "/import/run.sh"]
