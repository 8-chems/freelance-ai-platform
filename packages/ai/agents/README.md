Discovery agent (LangGraph.js). Nodes, in order:
ingest_message -> extract_fields (LLM, structured patch) -> update_context (deterministic merge + provenance)
-> engine_step (graph-engine) -> select_question (engine ranks, LLM phrases) -> respond (stream).
Checkpointer: Postgres, keyed by session id. Add an interrupt before proposal release (freelancer approval).
