"""Read Git change tokens in the selected remote checkout in one round trip."""
import hashlib
import json
import os
import subprocess


# Number of space-delimited fields before the path in each porcelain v2 record.
PATH_FIELD = {b"1": 8, b"2": 9, b"u": 10, b"?": 1}


def git(*args):
    return subprocess.check_output(["git", *args])


def versions():
    # Porcelain paths are relative to the repository root, even for a workspace
    # imported from a subdirectory. Remove only Git's trailing newline.
    os.chdir(git("rev-parse", "--show-toplevel")[:-1])
    status = git("status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all")
    changes = hashlib.sha256(status)
    history = hashlib.sha256(git("for-each-ref", "--format=%(objectname) %(refname)",
                                 "refs/heads", "refs/remotes", "refs/tags"))
    records = iter(status.split(b"\0"))
    for record in records:
        if record.startswith((b"# branch.oid ", b"# branch.head ")):
            history.update(record + b"\0")
        # Porcelain includes index blob IDs. For unstaged and untracked files,
        # another edit can leave the same status and even the same line counts.
        kind = record[:1]
        if kind == b"2":
            next(records)  # The original path follows a rename/copy record.
        fields = PATH_FIELD.get(kind)
        if fields is None:
            continue
        parts = record.split(b" ", fields)
        if kind != b"?" and parts[1][1:2] == b".":
            continue
        try:
            entry = os.lstat(parts[-1])
            changes.update(f"{entry.st_ino} {entry.st_size} {entry.st_mtime_ns} {entry.st_ctime_ns}\0".encode())
        except (FileNotFoundError, NotADirectoryError):
            changes.update(b"missing\0")
    return {"changes": changes.hexdigest(), "history": history.hexdigest()}


try:
    print(json.dumps(versions()))
except subprocess.CalledProcessError as error:
    raise SystemExit(error.returncode)
