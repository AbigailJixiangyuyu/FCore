"""Canonical endpoints for undirected interaction datasets."""


def undirected_pair(u: str, v: str) -> tuple[str, str]:
    return (u, v) if u <= v else (v, u)
