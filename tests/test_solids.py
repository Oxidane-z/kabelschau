"""The line drawings of plain solids that need no CAD program (tools/connectors/solids.py): what is hidden is left out."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools" / "connectors"))
import solids  # noqa: E402

FRONT = "0,0,1/0,1,0"


def _lines(faces, spec=FRONT):
    view = solids.seen(faces, spec)
    return view["bbox"], {tuple(sorted((tuple(a), tuple(b)))) for a, b in view["sharp"]}


def test_a_block_seen_from_the_front_is_a_rectangle_and_what_is_behind_it_is_left_out():
    front, behind = solids.box(0, 4, 0, 2, 0, 1), solids.box(1, 2, 1, 3, -5, -4)
    assert _lines(front) == ([0, 0, 4, 2], {((0, 0), (4, 0)), ((0, 0), (0, 2)), ((0, 2), (4, 2)), ((4, 0), (4, 2))})
    # of the one behind, only what stands out above
    box, lines = _lines(front + behind)
    assert box == [0, 0, 4, 3] and {((1, 2), (1, 3)), ((2, 2), (2, 3)), ((1, 3), (2, 3))} <= lines
    assert not [line for line in lines if any(0 < x < 4 and 0 < y < 2 for x, y in line)]


def test_two_blocks_in_one_plane_have_no_line_between_them_and_a_step_has_one():
    flush = _lines(solids.box(0, 2, 0, 2, 0, 1) + solids.box(2, 4, 0, 1, 0, 1))[1]
    assert ((2, 0), (2, 1)) not in flush and ((2, 1), (2, 2)) in flush
    step = _lines(solids.box(0, 2, 0, 2, 0, 1) + solids.box(2, 4, 0, 1, 0, 0.5))[1]
    assert ((2, 0), (2, 1)) in step


def test_a_hole_is_seen_into_from_the_side_and_not_through_the_back():
    block = solids.sink(solids.box(0, 4, 0, 4, 0, 4), (2, 2, 4), 2, 1)
    hole = {((1, 1), (1, 3)), ((1, 1), (3, 1)), ((1, 3), (3, 3)), ((3, 1), (3, 3))}
    assert hole <= _lines(block)[1]
    assert len(_lines(block, "0,0,-1/0,1,0")[1]) == 4
    # from a corner: nine edges of the block, four of the hole's mouth, and in it the far corner and two parts of its bottom
    assert len(_lines(block, "0.5,0.5,1/0,1,0")[1]) == 9 + 4 + 3


def test_an_outline_is_drawn_out_along_each_axis_with_its_faces_outward():
    # an L, and one look from each end: the same two shapes, the second as in a mirror
    ell = [(0, 0), (3, 0), (3, 1), (1, 1), (1, 2), (0, 2)]
    for axis, front, back in (("z", FRONT, "0,0,-1/0,1,0"), ("x", "1,0,0/0,0,1", "-1,0,0/0,0,1"), ("y", "0,1,0/1,0,0", "0,-1,0/1,0,0")):
        one, other = (_lines(solids.prism(axis, ell, 0, 1), spec) for spec in (front, back))
        assert one[0] == [0, 0, 3, 2] and other[0] == [-3, 0, 0, 2], axis
        assert ((1, 1), (3, 1)) in one[1] and ((-3, 1), (-1, 1)) in other[1] and len(one[1]) == len(other[1]) == 6


def test_a_hole_beside_the_part_is_refused():
    with pytest.raises(ValueError):
        solids.sink(solids.box(0, 1, 0, 1, 0, 1), (2, 2, 1), 0.2, 0.2)
