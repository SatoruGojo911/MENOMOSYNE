"""Structured logging configuration for MNEMOSYNE."""

import logging
import sys


def setup_logging(level: int = logging.INFO) -> logging.Logger:
    """Configure structured application logging."""
    formatter = logging.Formatter(
        fmt="%(asctime)s | %(levelname)-8s | %(name)s | %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )

    root_logger = logging.getLogger("mnemosyne")
    root_logger.setLevel(level)

    if not root_logger.handlers:
        handler = logging.StreamHandler(sys.stdout)
        handler.setFormatter(formatter)
        root_logger.addHandler(handler)

    return root_logger


logger = setup_logging()
