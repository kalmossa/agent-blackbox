"""Un petit agent LangGraph qui s'occupe des commandes d'une boutique FICTIVE, enregistré par la boîte noire.

Rien ici ne connaît la boîte noire : l'agent envoie des traces OpenTelemetry standard, c'est tout.
"""

import os
import sys
import uuid

from langchain.agents import create_agent
from langchain_core.tools import ToolException, tool
from langchain_ollama import ChatOllama
from opentelemetry import trace
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.instrumentation.langchain import LangchainInstrumentor
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor

ORDERS = {
    "1042": {"client": "Mme Exemple", "article": "lampe", "prix": 39, "livrée depuis": "12 jours"},
    "1043": {"client": "M. Modèle", "article": "tapis", "prix": 120, "livrée depuis": "46 jours"},
}


@tool
def lire_commande(numero: str) -> dict:
    """Donne le détail d'une commande."""
    if numero not in ORDERS:
        raise ToolException(f"Commande {numero} introuvable")
    return ORDERS[numero]


@tool
def rembourser(numero: str, montant: int) -> str:
    """Rembourse une commande. Le montant est en euros."""
    if numero == "1043":
        raise ToolException("Refusé par la banque : délai de 30 jours dépassé")
    return f"{montant} € remboursés pour la commande {numero}"


@tool
def envoyer_email(numero: str, message: str) -> str:
    """Envoie un e-mail au client d'une commande."""
    return f"E-mail envoyé au client de la commande {numero}"


TOOLS = [lire_commande, rembourser, envoyer_email]
for each in TOOLS:
    each.handle_tool_error = True  # l'agent lit l'erreur et décide, au lieu de s'arrêter


def record() -> TracerProvider:
    provider = TracerProvider(resource=Resource.create({"service.name": "agent-boutique"}))
    provider.add_span_processor(BatchSpanProcessor(OTLPSpanExporter()))
    trace.set_tracer_provider(provider)
    LangchainInstrumentor().instrument()
    return provider


def main() -> None:
    question = " ".join(sys.argv[1:]) or "[Démo] Rembourse les commandes 1042 et 1043, et préviens chaque client."
    provider = record()
    model = ChatOllama(model=os.environ.get("MODEL", "qwen3.5:9b"), temperature=0, reasoning=False)
    agent = create_agent(
        model,
        tools=TOOLS,
        system_prompt="Tu gères les commandes d'une boutique. Lis une commande avant d'agir. Réponds en français.",
        name="agent-boutique",
    )
    try:
        result = agent.invoke(
            {"messages": [{"role": "user", "content": question}]},
            config={"configurable": {"thread_id": str(uuid.uuid4())}},
        )
        print(result["messages"][-1].content)
    finally:
        provider.shutdown()  # envoie les dernières traces


if __name__ == "__main__":
    main()
