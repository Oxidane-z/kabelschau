"""Loading a harness description and rendering it, one SVG per wiring network."""
from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

from . import model
from .render import build_svg

_PHOTO_KEYS = ("housing_photo", "socket_photo")


@dataclass
class Harness:
    """A harness: its cables, connector definitions (by id) and connector styles (by id)."""
    cables: list
    connectors: dict = field(default_factory=dict)
    styles: dict = field(default_factory=dict)

    def network_names(self) -> list[str]:
        return sorted(model.networks(self.cables))

    def pinouts(self) -> list[tuple[str, dict]]:
        """``[(network_name, pinout)]`` for every independent wiring network, sorted by name."""
        groups = model.networks(self.cables)
        return [(name, model.aggregate_pinout(groups[name], name, self.connectors, self.styles))
                for name in sorted(groups)]

    def pinout(self, title: str = "harness") -> dict:
        """One pinout holding EVERY cable (all networks in a single diagram)."""
        return model.aggregate_pinout(self.cables, title, self.connectors, self.styles)

    def render(self, theme: dict | None = None) -> dict[str, str]:
        """``{network_name: svg}`` -- one diagram per wiring network."""
        return {name: build_svg(po, theme=theme) for name, po in self.pinouts()}

    def render_all(self, title: str = "harness", theme: dict | None = None) -> str:
        """A single SVG holding every cable. Raises ValueError if there are no cables."""
        return build_svg(self.pinout(title), theme=theme)


def _by_id(items) -> dict:
    return {i["id"]: i for i in (items or []) if isinstance(i, dict) and i.get("id")}


def _resolve_photos(styles: dict, asset_root: Path) -> dict:
    """Copy the styles with relative photo paths made absolute against ``asset_root``."""
    out = {}
    for sid, s in styles.items():
        s = dict(s)
        for k in _PHOTO_KEYS:
            if s.get(k) and not Path(s[k]).is_absolute():
                s[k] = str(asset_root / s[k])
        out[sid] = s
    return out


def from_dict(doc: dict, styles: list | dict | None = None,
              asset_root: str | Path | None = None) -> Harness:
    """Build a Harness from an already-parsed document ``{cables, connectors?, styles?}``.

    ``styles`` (a list of style dicts, or a dict by id) is merged over any ``styles`` in the
    document. Relative photo paths in styles resolve against ``asset_root`` (default: the current
    directory)."""
    doc = doc or {}
    st = _by_id(doc.get("styles"))
    st.update(styles if isinstance(styles, dict) else _by_id(styles))
    root = Path(asset_root) if asset_root is not None else Path.cwd()
    return Harness(cables=list(doc.get("cables") or []),
                   connectors=_by_id(doc.get("connectors")),
                   styles=_resolve_photos(st, root))


def load(path: str | Path, connectors: str | Path | None = None,
         asset_root: str | Path | None = None) -> Harness:
    """Load a harness YAML file.

    Connector styles come from the file's own ``styles:`` list and/or a separate style library:
    ``connectors`` if given, else a ``connectors.yaml`` next to the harness file if one exists.
    Relative photo paths resolve against ``asset_root`` (default: the harness file's directory)."""
    from .reader import load as read

    path = Path(path)
    doc = read(path.read_text(encoding="utf-8"), "cables-v1") or {}
    lib = Path(connectors) if connectors is not None else path.parent / "connectors.yaml"
    if connectors is not None and not lib.exists():
        raise FileNotFoundError("connector library not found: %s" % lib)
    lib_doc = (read(lib.read_text(encoding="utf-8"), "library") or {}) if lib.exists() else {}
    return from_dict(doc, styles=lib_doc.get("styles"),
                     asset_root=asset_root if asset_root is not None else path.parent)
