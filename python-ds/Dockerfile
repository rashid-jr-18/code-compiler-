FROM python:3.11-slim

WORKDIR /app

RUN pip install --no-cache-dir \
    numpy \
    pandas \
    matplotlib \
    seaborn \
    scikit-learn

COPY server.py /app/server.py

RUN useradd --create-home --shell /bin/bash dsuser
USER dsuser

ENV MPLBACKEND=Agg
EXPOSE 5000

CMD ["python", "/app/server.py"]
