"""Completa il pacchetto con lo ZIP SolidCraft della revisione fissata.
Richiede Python 3, internet e spazio su disco. Non esegue i sorgenti.
"""
import argparse
import csv
import hashlib
import io
from pathlib import Path
import shutil
import tempfile
import urllib.request
import zipfile

COMMIT = "d28911c8bb97f4be8190043606174f5a87ee0f4b"
URL = "https://codeload.github.com/tangency-labs/solidcraft/zip/" + COMMIT
DEST = "03_SOLIDCRAFT/solidcraft-" + COMMIT + ".zip"
REQUIRED = (
    "solidcore/Cargo.toml",
    "solidcore/crates/solidcore-kernel/src/hlr.rs",
    "solidcore/crates/solidcore-record/src/brep.rs",
    "crates/engine/src/drawing_view_exact.rs",
    "README.md",
)

def sha256_stream(stream):
    h = hashlib.sha256()
    while True:
        part = stream.read(1024 * 1024)
        if not part:
            break
        h.update(part)
    return h.hexdigest()

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--source-zip", type=Path, help="Usa un archivio SolidCraft già scaricato")
    args = parser.parse_args()
    src = args.archive.resolve()
    out = src.with_name(src.stem + "_con_SolidCraft.zip")
    if out.exists():
        raise SystemExit(f"Il file esiste già: {out}")
    with tempfile.TemporaryDirectory() as tmp:
        downloaded = Path(tmp) / "solidcraft.zip"
        if args.source_zip:
            shutil.copyfile(args.source_zip, downloaded)
        else:
            request = urllib.request.Request(URL, headers={"User-Agent": "CAD-package-builder/1.0"})
            with urllib.request.urlopen(request, timeout=120) as response, downloaded.open("wb") as f:
                shutil.copyfileobj(response, f)
        with zipfile.ZipFile(downloaded) as z:
            files = [n for n in z.namelist() if not n.endswith("/")]
            roots = {n.split("/", 1)[0] for n in files}
            if roots != {"solidcraft-" + COMMIT}:
                raise ValueError(f"Radice inattesa nello ZIP: {roots}")
            names = set(files)
            missing = [n for n in REQUIRED if "solidcraft-" + COMMIT + "/" + n not in names]
            if missing:
                raise ValueError(f"File richiesti assenti: {missing}")
            bad = z.testzip()
            if bad:
                raise ValueError(f"ZIP SolidCraft danneggiato: {bad}")
        with downloaded.open("rb") as f:
            digest = sha256_stream(f)
        partial = out.with_suffix(".partial")
        if partial.exists():
            raise SystemExit(f"File temporaneo già presente: {partial}")
        try:
            with zipfile.ZipFile(src) as old, zipfile.ZipFile(partial, "w", allowZip64=True) as new:
                if DEST in old.namelist():
                    raise ValueError("Il pacchetto contiene già il sorgente SolidCraft")
                for info in old.infolist():
                    if info.filename == "00_INVENTARIO.csv" or info.is_dir():
                        continue
                    data = old.read(info)
                    if info.filename == "00_LEGGIMI.md":
                        text = data.decode("utf-8")
                        text = text.replace("- NON incluso fisicamente: archivio sorgente SolidCraft.", "- INCLUSO SUCCESSIVAMENTE: archivio sorgente SolidCraft (vedere 03_SOLIDCRAFT/STATO_ACQUISIZIONE.txt). Lo stato iniziale era: non incluso fisicamente.")
                        data = text.encode("utf-8")
                    new.writestr(info, data)
                new.write(downloaded, DEST, compress_type=zipfile.ZIP_STORED)
                new.writestr("03_SOLIDCRAFT/STATO_ACQUISIZIONE.txt", f"Commit richiesto: {COMMIT}\nURL: {URL}\nSHA-256 archivio: {digest}\nControllo CRC: OK\nSorgenti non compilati né eseguiti.\nGli STEP mancanti restano da fornire.\n")
            with zipfile.ZipFile(partial, "r") as z:
                rows = []
                for info in z.infolist():
                    with z.open(info) as f:
                        rows.append((info.filename, info.file_size, sha256_stream(f)))
            inventory = io.StringIO(newline="")
            writer = csv.writer(inventory)
            writer.writerow(["percorso", "byte", "sha256"])
            writer.writerows(rows)
            with zipfile.ZipFile(partial, "a", compression=zipfile.ZIP_DEFLATED) as z:
                z.writestr("00_INVENTARIO.csv", inventory.getvalue())
            with zipfile.ZipFile(partial) as z:
                if z.testzip() is not None:
                    raise ValueError("Pacchetto finale danneggiato")
            partial.rename(out)
        finally:
            if partial.exists():
                partial.unlink()
    print(f"Creato: {out}")
    print("Gli eventuali STEP mancanti devono ancora essere aggiunti.")

if __name__ == "__main__":
    main()
