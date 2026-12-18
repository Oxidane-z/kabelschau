"""Kabelschau - wiring-harness diagrams as SVG, from a YAML cable list. Pure Python.

    import kabelschau
    harness = kabelschau.load("cables.yaml")
    for name, svg in harness.render().items():
        ...
"""
from .design import Design, Issue
from .harness import Harness, from_dict, load
from .model import aggregate_pinout, cref_of, networks, slug
from .render import build_svg

__version__ = "0.2.0"
__all__ = ["Design", "Issue", "Harness", "load", "from_dict", "build_svg", "aggregate_pinout", "networks", "cref_of",
           "slug", "__version__"]
