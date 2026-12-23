"""The connectivity graph of a design as the System view and other programs ask for it. graph.py makes it, and says what
is in it; this module is above the design, to make one of a document.

    connectivity(doc)      the graph of a design given as a dictionary
    graph(design)          the same, of a Design already made (``Design.system()``)
    core(design)           what joins what in it, without the tests, links and networks
    path(graph, a, b)      the nodes and wires between two nodes of the graph, or why there are none
"""
from __future__ import annotations

from .design import Design
from .graph import core, graph, path        # noqa: F401  asked for here, made there


def connectivity(doc: dict) -> dict:
    """The connectivity graph of a design given as a dictionary."""
    return graph(Design(doc))
