# Chrono Desk agent (push mode). Reads the host's /proc, /sys and / read-only; opens no port.
FROM python:3.12-alpine
LABEL org.opencontainers.image.source="https://github.com/Baremetal-Core/chrono-desk" \
      org.opencontainers.image.description="Chrono Desk metrics agent (push mode)" \
      org.opencontainers.image.licenses="MIT"
COPY chrono-agent.py /usr/local/bin/chrono-agent
ENV CHRONO_AGENT_HOST_PROC=/host/proc \
    CHRONO_AGENT_HOST_SYS=/host/sys \
    CHRONO_AGENT_DISK=/host \
    PYTHONUNBUFFERED=1
USER 65534:65534
ENTRYPOINT ["python3", "/usr/local/bin/chrono-agent"]
