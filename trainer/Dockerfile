# The "RL container": runs the ART trainer on data exported from UML Chat.
# Dry run (any machine):   docker build -t uml-chat-trainer . && docker run --rm -v "$PWD:/data" uml-chat-trainer --input /data/export.jsonl --dry-run
# Training (NVIDIA GPU):   docker build --build-arg WITH_GPU=1 -t uml-chat-trainer . && docker run --gpus all --rm -v "$PWD:/data" uml-chat-trainer --input /data/export.jsonl --mode sft
FROM python:3.12-slim
ARG WITH_GPU=0
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt \
 && if [ "$WITH_GPU" = "1" ]; then pip install --no-cache-dir --extra-index-url https://download.pytorch.org/whl/cu128 "openpipe-art[backend]"; fi
COPY train_art.py sample_export.jsonl ./
ENTRYPOINT ["python", "train_art.py"]
CMD ["--input", "sample_export.jsonl", "--dry-run"]
