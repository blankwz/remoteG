"""Loopback-only SSH protocol fixture (Paramiko). No OS accounts or sshd changes.

Run with the isolated venv installed under target/local-qa. All input is generated
test data; only command kinds, byte counts, and SHA256 hashes are logged.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import socket
import threading
import time
import paramiko

parser = argparse.ArgumentParser()
parser.add_argument("output")
args = parser.parse_args()
root = Path(args.output)
root.mkdir(parents=True, exist_ok=True)
key = paramiko.RSAKey.generate(2048)
listener = socket.socket()
listener.bind(("127.0.0.1", 0))
listener.listen(16)
password = "fixture-only p@ss'汉字$42"
lock = threading.Lock()


def log(event):
    with lock:
        with (root / "events.jsonl").open("a", encoding="utf-8") as out:
            out.write(json.dumps(event) + "\n")


class Server(paramiko.ServerInterface):
    def get_allowed_auths(self, username):
        return "password,publickey"

    def check_auth_password(self, username, supplied):
        accepted = username == "fixture" and supplied == password
        log({"kind": "password-auth", "accepted": accepted})
        return paramiko.AUTH_SUCCESSFUL if accepted else paramiko.AUTH_FAILED

    def check_auth_publickey(self, username, supplied):
        accepted = username == "fixture" and supplied.asbytes() == key.asbytes()
        log({"kind": "key-auth", "accepted": accepted})
        return paramiko.AUTH_SUCCESSFUL if accepted else paramiko.AUTH_FAILED

    def check_channel_request(self, kind, chanid):
        return paramiko.OPEN_SUCCEEDED if kind == "session" else paramiko.OPEN_FAILED_ADMINISTRATIVELY_PROHIBITED

    def check_channel_exec_request(self, channel, command):
        threading.Thread(target=execute, args=(channel, command.decode("utf-8")), daemon=True).start()
        return True


def execute(channel, command):
    try:
        if command in ["probe", "echo RD_SSH_OK && uname -m"]:
            channel.sendall(b"RD_SSH_OK\nx86_64\n")
        elif command == "upload" or command.endswith("bash -s; fi") or "cat > /opt/rd-relay/rd-relay.new" in command:
            digest = hashlib.sha256()
            length = 0
            while True:
                data = channel.recv(32768)
                if not data:
                    break
                digest.update(data)
                length += len(data)
            channel.sendall(json.dumps({"bytes": length, "sha256": digest.hexdigest()}).encode())
            log({"kind": "upload", "bytes": length, "sha256": digest.hexdigest(), "type": "installer" if command.endswith("bash -s; fi") else "binary"})
            if command != "upload":
                channel.sendall_stderr(b"Fixture received installer; deliberately did not execute Linux system changes.\n")
                channel.send_exit_status(73)
                return
        elif command == "redact":
            channel.sendall(password.encode())
            channel.sendall_stderr(password.encode())
        elif command == "fail":
            channel.sendall_stderr(b"fixture permission denied\n")
            channel.send_exit_status(23)
            return
        elif command == "sleep":
            time.sleep(5)
        elif command == "overflow":
            channel.sendall(b"X" * (3 * 1024 * 1024))
        else:
            channel.sendall_stderr(b"unknown fixture command")
            channel.send_exit_status(127)
            return
        channel.send_exit_status(0)
    except (OSError, EOFError):
        pass
    finally:
        channel.close()


def serve(client):
    transport = paramiko.Transport(client)
    transport.add_server_key(key)
    try:
        transport.start_server(server=Server())
        channels = []
        while transport.is_active():
            channel = transport.accept(1)
            if channel is not None:
                channels.append(channel)
            channels = [channel for channel in channels if not channel.closed]
    except (paramiko.SSHException, EOFError, OSError):
        pass  # keyscan's unsupported algorithm probes are expected to disconnect.
    finally:
        transport.close()


key.write_private_key_file(str(root / "client.pem"))
(root / "server.json").write_text(json.dumps({"pid": os.getpid(), "host": "127.0.0.1", "port": listener.getsockname()[1], "algorithm": key.get_name(), "publicKey": key.get_base64()}), encoding="utf-8")
other = paramiko.RSAKey.generate(2048)
(root / "other-key.json").write_text(json.dumps({"algorithm": other.get_name(), "publicKey": other.get_base64()}), encoding="utf-8")
print(json.dumps({"port": listener.getsockname()[1]}), flush=True)
while True:
    client, _ = listener.accept()
    threading.Thread(target=serve, args=(client,), daemon=True).start()
