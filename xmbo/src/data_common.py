# -*- coding: utf-8 -*-
def Q(n, stem, opts, group=None):
    """opts: [(text, is_true, per_option_exp), ...]"""
    return {"n": n, "stem": stem, "opts": opts, "group": group}
