"""
Research Question Formulator

Uses LLM to decompose natural language questions into structured research plans.
"""

import json
import logging
from typing import Dict, List, Optional, Any

logger = logging.getLogger(__name__)

def _llm_available() -> bool:
    """Lazy probe — avoid import-time freezes from provider init."""
    try:
        from .llm_provider.llm_abstract import get_llm_provider

        return get_llm_provider().is_available()
    except Exception:
        return False


# Tests may patch this. None = not probed yet (lazy).
LLM_AVAILABLE: Optional[bool] = None


def _resolve_llm_available() -> bool:
    global LLM_AVAILABLE
    if LLM_AVAILABLE is None:
        LLM_AVAILABLE = _llm_available()
    return bool(LLM_AVAILABLE)


class ResearchQuestionFormulator:
    """
    Uses LLM to decompose natural language questions into structured research plan.
    """
    
    def __init__(self):
        self.llm = None
        if _resolve_llm_available():
            try:
                from .llm_provider.llm_abstract import get_llm_provider

                self.llm = get_llm_provider()
                if not self.llm.is_available():
                    self.llm = None
            except Exception as e:
                logger.warning(f"LLM service not available: {e}")
    
    async def formulate_research_plan(
        self,
        question: str,
        context: Dict[str, Any]
    ) -> Dict[str, Any]:
        """
        Decompose question into structured research plan.
        
        Input: "What is the evidence for urolithin A and mitochondrial aging?"
        
        Output:
        {
            "primary_question": "...",
            "entities": {
                "compound": "urolithin A",
                "active_compounds": ["urolithin A"],
                "disease": "aging",
                "mechanisms_of_interest": ["mitophagy", "mitochondrial dysfunction"]
            },
            "sub_questions": [...],
            "portal_queries": {
                "pubmed": [...]
            }
        }
        """
        if not self.llm:
            # Fallback: Simple extraction without LLM
            return self._simple_formulation(question, context)
        
        prompt = f"""Decompose this research question into a structured research plan:

Question: {question}
Context: {json.dumps(context, indent=2)}

Extract:
1. Primary question
2. Key entities (compound, disease, mechanisms)
3. Sub-questions to answer
4. PubMed search queries (use advanced syntax)

Return JSON only:
{{
    "primary_question": "...",
    "entities": {{
        "compound": "...",
        "active_compounds": [...],
        "disease": "...",
        "mechanisms_of_interest": [...]
    }},
    "sub_questions": [
        "What active compounds are in [compound]?",
        "What mechanisms do [active_compounds] target?",
        "What evidence exists for [compound] in [disease]?"
    ],
    "portal_queries": {{
        "pubmed": [
            "[compound] AND [disease]",
            "[active_compound] AND [disease] AND angiogenesis"
        ]
    }}
}}"""
        
        try:
            llm_resp = await self.llm.chat(
                prompt=prompt,
                system_message="You are a biomedical research analyst. Return valid JSON only.",
                temperature=0.3,
                max_tokens=1500,
            )
            response = llm_resp.text.strip()
            if "```json" in response:
                response = response.split("```json")[1].split("```")[0].strip()
            elif "```" in response:
                response = response.split("```")[1].split("```")[0].strip()
            
            plan = json.loads(response)
            return plan
        
        except Exception as e:
            logger.warning(f"LLM formulation failed: {e}, using fallback")
            return self._simple_formulation(question, context)
    
    def _simple_formulation(
        self,
        question: str,
        context: Dict[str, Any]
    ) -> Dict[str, Any]:
        """
        Simple fallback formulation without LLM.
        
        Improved extraction: tries to find compound names, not just first word.
        """
        import re

        hallmark = (context.get("hallmark") or "").replace("_", " ").strip()
        disease = (context.get("disease") or hallmark or "aging longevity").replace("_", " ")

        # Check context first for compound/drug (more reliable than extracting from question)
        compound = context.get("compound") or context.get("drug") or context.get("food")
        if compound and compound.lower() not in ["unknown", "unknown drug", "unknown compound"]:
            pass  # compound is already set from context
        else:
            compound = None  # Will be extracted from question below

        # Longevity compound-evidence path: use the caller query directly
        if context.get("type") == "compound_evidence" and compound:
            topic = hallmark or "aging longevity"
            pubmed_queries = [
                f'"{compound}" AND ({topic} OR aging OR longevity)',
                f"{compound} AND aging AND longevity",
                question,
            ]
            return {
                "primary_question": question,
                "entities": {
                    "compound": compound,
                    "disease": disease,
                    "hallmark": hallmark,
                    "mechanisms_of_interest": [],
                },
                "sub_questions": [
                    f"What mechanisms does {compound} target in aging?",
                    f"What clinical evidence exists for {compound} and {topic}?",
                ],
                "portal_queries": {"pubmed": pubmed_queries},
            }

        # Better compound extraction: look for common patterns (only if not in context)
        question_lower = question.lower()
        question_original = question

        # Common compound patterns (longevity compounds first)
        compound_patterns = [
            r"(berberine|metformin|rapamycin|spermidine|folate|urolithin\s*a|nmn|nr)",
            r"(vitamin\s+[A-Z0-9]+)",
            r"(omega[\s\-]?3|fish\s+oil)",
            r"(green\s+tea|EGCG)",
            r"(curcumin|turmeric)",
            r"(fisetin|quercetin|resveratrol|coenzyme\s*q10|coq10)",
        ]

        if not compound:
            for pattern in compound_patterns:
                match = re.search(pattern, question_lower, re.IGNORECASE)
                if match:
                    start, end = match.span()
                    compound = question_original[start:end].strip()
                    break

        # Pattern: "How do/does X help/interact/target..." - extract X (stop at action verb)
        # Use non-greedy match to stop at first action verb
        action_verbs = r"(?:help|target|prevent|interact|work|affect|inhibit|activate|with|in)"
        if not compound:
            match = re.search(rf"(?:how\s+)?(?:do|does)\s+([^?]+?)\s+{action_verbs}", question_lower)
            if match:
                potential = match.group(1).strip()
                # Extract only the compound name (first 1-2 words, stop at action verbs)
                words = potential.split()
                compound_words = []
                stop_at = {"interact", "help", "target", "prevent", "work", "affect", "inhibit", "activate", "with", "in", "the", "a", "an", "for"}
                for word in words:
                    if word.lower() in stop_at:
                        break  # Stop at first action verb or stop word
                    compound_words.append(word)
                    if len(compound_words) >= 2:  # Compound names are usually 1-2 words
                        break
                if compound_words:
                    compound = " ".join(compound_words)
        
        # Pattern: "What compounds/foods X..." - extract X (the thing being asked about)
        if not compound:
            match = re.search(r"what\s+(?:compounds|foods)\s+([^?]+)", question_lower)
            if match:
                potential = match.group(1).strip()
                words = [w for w in potential.split() if w.lower() not in ["the", "a", "an", "help", "prevent", "target"]]
                if words:
                    compound = " ".join(words[:3])
        
        # Pattern: "What X help/prevent..." - extract X (but not if it's "compounds" or "foods")
        if not compound:
            match = re.search(r"what\s+([^?]+?)\s+(?:help|prevent|target)", question_lower)
            if match:
                potential = match.group(1).strip()
                # Skip if it's just "compounds" or "foods"
                if potential.lower() not in ["compounds", "foods"]:
                    words = [w for w in potential.split() if w.lower() not in ["the", "a", "an", "compounds", "foods"]]
                    if words:
                        compound = " ".join(words[:3])
        
        # Pattern: "What mechanisms does X target" - extract X
        if not compound:
            match = re.search(r"what\s+mechanisms\s+does\s+([^?]+?)\s+target", question_lower)
            if match:
                compound = match.group(1).strip()
        
        # Final fallback: extract meaningful words (skip question words)
        if not compound:
            stop_words = {"how", "do", "does", "what", "compounds", "foods", "help", "with", "the", "a", "an", "in", "for", "and", "or"}
            words = [w for w in question.split() if w.lower() not in stop_words]
            if len(words) >= 2:
                compound = " ".join(words[:3])
            elif words:
                compound = words[0]
            else:
                compound = "unknown"
        
        # Clean up compound name
        compound = compound.strip().title() if compound else "unknown"
        
        # Normalize disease / aging topic names for PubMed
        disease_normalized = disease
        disease_mappings = {
            "aging longevity": "aging",
            "aging_longevity": "aging",
            "biological aging": "aging",
            "mitochondrial dysfunction": "mitochondrial aging",
            "nutrient sensing": "nutrient sensing aging",
            "cellular senescence": "cellular senescence",
        }

        if disease.lower() in disease_mappings:
            disease_normalized = disease_mappings[disease.lower()]
        elif not disease_normalized or disease_normalized.lower() in ("unknown", ""):
            disease_normalized = "aging"

        pubmed_queries = [
            f'"{compound}" AND ({disease_normalized} OR aging OR longevity)',
            f"{compound} AND {disease_normalized}",
            f"{compound} AND aging AND longevity",
        ]

        return {
            "primary_question": question,
            "entities": {
                "compound": compound,
                "disease": disease_normalized,
                "mechanisms_of_interest": []
            },
            "sub_questions": [
                f"What mechanisms does {compound} target in aging?",
                f"What evidence exists for {compound} and {disease_normalized}?"
            ],
            "portal_queries": {
                "pubmed": pubmed_queries
            }
        }










