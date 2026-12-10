#!/usr/bin/env python3
"""Test worker of `tests/support/painel.ts` (decision 14 of #4717).

Usage: painelWorker.py <painel folder> <request fifo> <response fifo> <ready file>

Imports `painel` once, then serves one JSON request per line of the request FIFO
(`{"argv", "cwd", "env", "input"}`). Each request runs in a forked child, so every
call starts from the freshly imported module (no global or environment leaks), and
the answer is one JSON line `{"code", "out", "err"}` on the response FIFO. The loop
ends at end of file of the request FIFO. Linux and macOS only (`fork`).
"""
import json
import os
import sys
import tempfile
import traceback


def run_child(painel, req, out_file, err_file, in_file):
    """In the forked child: wire fds 0, 1 and 2, then run `painel.main(argv)`. Never returns."""
    code = 1
    try:
        os.dup2(in_file.fileno(), 0)
        os.dup2(out_file.fileno(), 1)
        os.dup2(err_file.fileno(), 2)
        cwd = req.get("cwd")
        if cwd:
            os.chdir(cwd)
        env = req.get("env")
        if env is not None:
            os.environ.clear()
            os.environ.update(env)
        argv = [str(a) for a in req["argv"]]
        sys.argv = ["painel.py", *argv]
        sys.stdin = open(0, "r", encoding="utf-8", closefd=False)
        sys.stdout = open(1, "w", encoding="utf-8", closefd=False)
        sys.stderr = open(2, "w", encoding="utf-8", closefd=False)
        try:
            result = painel.main(argv)
            code = 0 if result is None else int(result)
        except SystemExit as e:
            if e.code is None:
                code = 0
            elif isinstance(e.code, int):
                code = e.code
            else:
                print(e.code, file=sys.stderr)
                code = 1
    except BaseException:
        try:
            traceback.print_exc(file=sys.stderr)
        except BaseException:
            pass
        code = 1
    finally:
        for stream in (sys.stdout, sys.stderr):
            try:
                stream.flush()
            except BaseException:
                pass
        os._exit(code & 0xFF)


def serve(painel, req):
    with tempfile.TemporaryFile() as in_file, tempfile.TemporaryFile() as out_file, tempfile.TemporaryFile() as err_file:
        in_file.write((req.get("input") or "").encode("utf-8"))
        in_file.flush()
        in_file.seek(0)
        sys.stdout.flush()
        sys.stderr.flush()
        pid = os.fork()
        if pid == 0:
            run_child(painel, req, out_file, err_file, in_file)
        _, status = os.waitpid(pid, 0)
        if os.WIFEXITED(status):
            code = os.WEXITSTATUS(status)
        else:
            code = 128 + os.WTERMSIG(status)
        out_file.seek(0)
        err_file.seek(0)
        return {
            "code": code,
            "out": out_file.read().decode("utf-8", errors="replace"),
            "err": err_file.read().decode("utf-8", errors="replace"),
        }


def main():
    folder, request_fifo, response_fifo, ready = sys.argv[1:5]
    sys.path.insert(0, folder)
    import painel

    # The helper holds the request FIFO open, then waits for `ready` before opening the response FIFO: each open of a
    # FIFO blocks until the other end opens, so the order here is request first, `ready`, then response.
    with open(request_fifo, "r", encoding="utf-8") as requests:
        with open(ready, "w"):
            pass
        with open(response_fifo, "w", encoding="utf-8") as responses:
            serve_all(painel, requests, responses)


def serve_all(painel, requests, responses):
    for line in requests:
        line = line.strip()
        if not line:
            continue
        responses.write(json.dumps(serve(painel, json.loads(line))) + "\n")
        responses.flush()


if __name__ == "__main__":
    main()
