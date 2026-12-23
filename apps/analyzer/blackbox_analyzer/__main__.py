"""Service : lit le journal Kafka, publie les constats.

Il ne valide jamais sa position : à chaque démarrage, il relit tout le journal et retrouve son état.
C'est simple et sûr (identifiants stables), au prix d'un démarrage plus long quand le journal grossit.
"""

from __future__ import annotations

import json
import logging
import os
import signal

from confluent_kafka import Consumer, KafkaError, KafkaException, Producer

from .detectors import SessionAnalyzer
from .model import Event

log = logging.getLogger("analyzer")


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    brokers = os.environ["KAFKA_BROKERS"]
    findings_topic = os.environ.get("KAFKA_FINDINGS_TOPIC", "agent.findings")
    consumer = Consumer(
        {
            "bootstrap.servers": brokers,
            "group.id": os.environ.get("KAFKA_ANALYZER_GROUP", "analyzer"),
            "auto.offset.reset": "earliest",
            "enable.auto.commit": False,
        }
    )
    producer = Producer({"bootstrap.servers": brokers, "enable.idempotence": True})
    sessions: dict[tuple[str, str], SessionAnalyzer] = {}

    def reset(_consumer: Consumer, partitions: list) -> None:
        # Les partitions attribuées repartent du début : l'état repart de zéro avec elles.
        sessions.clear()
        log.info("Partitions attribuées : %s", [p.partition for p in partitions])

    running = True

    def stop(*_: object) -> None:
        nonlocal running
        running = False

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    consumer.subscribe([os.environ.get("KAFKA_TOPIC", "agent.events")], on_assign=reset)
    try:
        while running:
            message = consumer.poll(1.0)
            producer.poll(0)
            if message is None:
                continue
            if error := message.error():
                if error.code() == KafkaError.UNKNOWN_TOPIC_OR_PART:
                    continue  # l'API crée le topic à son premier démarrage
                raise KafkaException(error)
            try:
                event = Event.from_journal(json.loads(message.value()))
            except (ValueError, KeyError, TypeError, AttributeError):
                continue  # l'API met déjà de côté les messages illisibles
            analyzer = sessions.setdefault((event.tenant_id, event.session_id), SessionAnalyzer())
            for finding in analyzer.observe(event):
                producer.produce(
                    findings_topic,
                    key=f"{finding.tenant_id}:{finding.session_id}",
                    value=json.dumps(finding.to_message(), ensure_ascii=False),
                )
                log.info("%s dans %s", finding.detector, finding.session_id)
    finally:
        producer.flush(10)
        consumer.close()


if __name__ == "__main__":
    main()
