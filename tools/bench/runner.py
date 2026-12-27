"""Runs one Python engine inside its own venv (Python 3.10) and prints one JSON line:
{"stages": {...seconds...}, "torch_peak_mb": N}

    python runner.py hunyuan|triposg|triposr --repo DIR --check --device cuda|mps|cpu
    python runner.py hunyuan|triposg|triposr --repo DIR --prefetch
    python runner.py hunyuan|triposg|triposr --repo DIR --image IN --out OUT.glb [--seed N]
                     [--device cuda|mps|cpu] [--vram-cap-gb N] [--offload none|model|sequential]
    python runner.py hunyuan --variant mini|2|mv|2.1 ...
    python runner.py partcrafter --parts N ...
    python runner.py flexpart --points "0.3,0.5;0.7,0.2" ...
    python runner.py step1x ...
    python runner.py photos [--variant pi3|vggt] --repo DIR --image IN --out OUT.glb
    python runner.py cut --repo DIR --image IN --out OUT.png

--vram-cap-gb emulates a smaller card on this one; --offload is the memory ladder:
model = one pipeline stage on the GPU at a time, sequential = layer by layer from RAM.

Several photos of one object lie beside --image as view-1.png, view-2.png and so on.
"""

import argparse
import dataclasses
import functools
import gc
import hashlib
import importlib
import importlib.util
import json
import os
import shutil
import sys
import tempfile
import threading
import time
import types
from fnmatch import fnmatch
from pathlib import Path


class NoMatting:
    """rembg imports pymatting, and pymatting numba, for an alpha matting no engine here asks for: each calls
    rembg.remove without it. numba's compiled files carry no signature Windows knows, Smart App Control refuses
    to load them, and the import alone ended the run (a letter of 2026-11-27). So pymatting is a stand-in,
    which also spares the seconds numba takes to compile pymatting as it is imported."""

    def find_spec(self, name, path=None, target=None):
        return importlib.util.spec_from_loader(name, self, is_package=True) if name.split(".")[0] == "pymatting" else None

    def create_module(self, spec):
        return None

    def exec_module(self, module):
        def stand_in(name):
            if name.startswith("__"):
                raise AttributeError(name)

            def never(*_, **__):
                raise RuntimeError(f"pymatting.{name} is left out: alpha matting is off in Polyzon Maker")
            return never
        module.__getattr__ = stand_in


sys.meta_path.insert(0, NoMatting())

# Each Hugging Face repository the engines take, at one commit, with the hash of every file taken from it.
# An engine's config.yaml names the code it builds (Hunyuan3D, TripoSR), so a file that is not the one
# pinned could run anything: what arrives is checked, from Hugging Face or its mirror alike. Made, and made
# again for a new version of a model, by `node tools/bench/pins.mjs`.
#
# A model built by huggingface_hub's PyTorchModelHubMixin (VGGT, BriaRMBG) reads only these two, and
# pytorch_model.bin where there is no model.safetensors: the other copies a repository holds of the same model
# (VGGT-1B's model.pt, RMBG-1.4's .pth, .bin and ONNX ones) are never read.
MIXIN = ["config.json", "model.safetensors"]
PINS = {  # made by pins.mjs
    "tencent/Hunyuan3D-2mini": ("f90a0f7df7d5e6f71109cf333f6a95a0ae3194a6", {
        "hunyuan3d-dit-v2-mini-turbo/config.yaml": "git:70a77756aaa5429626f4106e2cd882ca494221ab",
        "hunyuan3d-dit-v2-mini-turbo/model.fp16.safetensors": "sha256:bdbcef30dd0149a281e17d5b5b1fdad1122c904e098a42f3100e04e03c247bc4",
        "hunyuan3d-vae-v2-mini-turbo/config.yaml": "git:e27bf69954e893d82127624b2b646d73ee610c08",
        "hunyuan3d-vae-v2-mini-turbo/model.fp16.safetensors": "sha256:5dcaca67a8da9e7079fb7b55714a572d0651ac95983bb43099913feaf6738f94",
    }),
    "tencent/Hunyuan3D-2": ("9cd649ba6913f7a852e3286bad86bfa9a2d83dcf", {
        "hunyuan3d-dit-v2-0-turbo/config.yaml": "git:e3c0f850dd87f0f1b59f604e396cf665966011a7",
        "hunyuan3d-dit-v2-0-turbo/model.fp16.safetensors": "sha256:5ee5a81e4df08a1c65b79910bf5b145a90376e526794f4607a4d5d068d62f269",
        "hunyuan3d-vae-v2-0-turbo/config.yaml": "git:d4bf4d5ee1874c8e828a5296ff5e44d4fcb5b349",
        "hunyuan3d-vae-v2-0-turbo/model.fp16.safetensors": "sha256:66b7af697118db2de00c22f63a385c75f9049709739281971837af9e4ce31cb4",
    }),
    "tencent/Hunyuan3D-2mv": ("3a761b539b29fe4ff64714813aa9560fd66f5de0", {
        "hunyuan3d-dit-v2-mv-turbo/config.yaml": "git:9d36691622a301b7962d11107e6e032ee411315d",
        "hunyuan3d-dit-v2-mv-turbo/model.fp16.safetensors": "sha256:172d7a989b99f66af760da0080d8c6f6350c72609536cf0c55b87a4afa574e45",
    }),
    "tencent/Hunyuan3D-2.1": ("0b94677654c57bb9a6b6845cd7b704ccf551d327", {
        "hunyuan3d-dit-v2-1/config.yaml": "git:695b7d5c6ba96a7f1f849430da23b21c682d8116",
        "hunyuan3d-dit-v2-1/model.fp16.ckpt": "sha256:6b519fc7242f78e9b5f47ea4d55668fe3d944a2d27332f4ca68d29a6ff603f5e",
    }),
    "VAST-AI/TripoSG": ("2c1c516d22d58db486a058d98d31bb6177344e06", {
        ".gitattributes": "git:b2fd9eefc9bc7f77fa55c60257a6bf150595a3d3",
        "README.md": "git:d48215b406cdefabfc7c390b2a9a8d7801fe0394",
        "feature_extractor_dinov2/preprocessor_config.json": "git:ff5b47c2edcd1d3556d63c01a65d93b58b9efce1",
        "image_encoder_dinov2/config.json": "git:c3f240c5cdb94dca9e2a4062ac0270bbe3d3c2e6",
        "image_encoder_dinov2/model.safetensors": "sha256:399fba97a95f22c36834418bc69373364a99af3a1153da1c0fb31db567c92e23",
        "model_index.json": "git:0afa776ede6a8db5688a859f9d2d3e3bf7c0bb6c",
        "scheduler/scheduler_config.json": "git:da0fa53502688a5768223aa7f446473365ca9b1d",
        "transformer/config.json": "git:a21d98d45b148c4831a53e002a4be20744e82b37",
        "transformer/diffusion_pytorch_model.safetensors": "sha256:9192b5923f7b605b394192809aa2ceb73bf0f4009674d8e3b999b45bb97d4bf2",
        "vae/config.json": "git:c5d72c0a6aecccd736df57dcecd42212ed35c449",
        "vae/diffusion_pytorch_model.safetensors": "sha256:a2e667c24927a5a35e5f19fcb4c75890e9399aa966b6db8131d7df733a750c8b",
    }),
    "gucci233/FlexPart": ("c0d5a23dddc1646431e3f98504ca3110a8010b43", {
        ".gitattributes": "git:a6344aac8c09253b3b630fb776ae94478aa0275b",
        "README.md": "git:1e7348a0b6d20b6fb97b059b27e47c7e737b7a1f",
        "diffusion_pytorch_model.safetensors": "sha256:bc6bcedf4702d98745222f7851f611aa555d73bb373ae4bc107bd1de43e279f2",
        "model_index.json": "git:fff058f9c40f3b76de18046bf8d2882973f48df1",
    }),
    "wgsxm/PartCrafter": ("69a0ffc1dad5e48e7e5ed91c0609f2b1276eb31f", {
        ".gitattributes": "git:a6344aac8c09253b3b630fb776ae94478aa0275b",
        "README.md": "git:26c3956dc98d348210a2a84565c0a2a9db523faa",
        "feature_extractor_dinov2/preprocessor_config.json": "git:ff5b47c2edcd1d3556d63c01a65d93b58b9efce1",
        "image_encoder_dinov2/config.json": "git:5e9d5cdca633ae80a48470aab1d781b04c377598",
        "image_encoder_dinov2/model.safetensors": "sha256:aa0b83921a3339259fb1ef684ce63c9d09b5a45f9998e0789a0ad4cba318b07b",
        "model_index.json": "git:bbd40a80fce8fdf78c2a5880bd8bc9620bb0884a",
        "scheduler/scheduler_config.json": "git:1114433d587fdd738bfd703d7163982df468f9b6",
        "transformer/config.json": "git:5aa569206c601b4895c5b9e37e345fc51a29b895",
        "transformer/diffusion_pytorch_model.safetensors": "sha256:915aba1d29c626d960305a0d36a6edb7798288a19c6724388b005c2fa53bcbf8",
        "vae/config.json": "git:4e372be189914d498950c05a3b2192cf372ace03",
        "vae/diffusion_pytorch_model.safetensors": "sha256:b43b006e5692223877427cdb568c2c1477f52a2d226db4d5eb354b4886c167a4",
    }),
    "stepfun-ai/Step1X-3D": ("bf7084495b3a72222f36549b7942948aa4d9daa7", {
        "Step1X-3D-Geometry-1300m/model_index.json": "git:d5ab48389b3079791b79b28989c6681d5a4ed085",
        "Step1X-3D-Geometry-1300m/scheduler/scheduler_config.json": "git:c050b0603691e1e6151ea3c445317b2f05fa0ef4",
        "Step1X-3D-Geometry-1300m/transformer/config.json": "git:e41bf70c855285dea9e8b4751781e37d18bbf979",
        "Step1X-3D-Geometry-1300m/transformer/diffusion_pytorch_model.safetensors": "sha256:a8cfc27716009acc60035f2489a9b61de81790625b70aa27a682efc99a5137a9",
        "Step1X-3D-Geometry-1300m/vae/config.json": "git:feb85fac0a393217ecbabdebf9db8683d3ef2138",
        "Step1X-3D-Geometry-1300m/vae/diffusion_pytorch_model.safetensors": "sha256:aa1b17360f6614a54ab3b971c966cfe64ff87a5445186b02c666e634b59c8302",
        "Step1X-3D-Geometry-1300m/visual_eature_extractor/preprocessor_config.json": "git:051e8682efc08fe54a2f3ddf6bea75eaab55b04c",
        "Step1X-3D-Geometry-1300m/visual_encoder/config.json": "git:daf3fc91afc738206efa0ef001fd1fee4a49638f",
        "Step1X-3D-Geometry-1300m/visual_encoder/diffusion_pytorch_model.safetensors": "sha256:c07f8abe3af5db214e3341c9f23fb2351cb15591afdae0da8e835dfabc42e850",
    }),
    "briaai/RMBG-1.4": ("2ceba5a5efaec153162aedea169f76caf9b46cf8", {
        "config.json": "git:a587b1fea5d4c20cc7be9ce8790300e414ebed9d",
        "model.safetensors": "sha256:46ef7fe46f2ae284d8f1aaa24bfa5fca5ef25a34e2c7caa890a0029eb100e87f",
    }),
    "stabilityai/TripoSR": ("5b521936b01fbe1890f6f9baed0254ab6351c04a", {
        ".gitattributes": "git:3217fd3833103daf6f13706bda7ffd0f686f0ef6",
        "README.md": "git:e1bcca137e14a0aebb951187ffd3b2e71936aa7b",
        "config.yaml": "git:fa3e59a701f02679bd1dca02fbaf97306174d291",
        "figures/input800.mp4": "sha256:b2da16c42c2e03139e297d6930bcff7a99c595cc100b545861519793c662500f",
        "figures/output_examples.mp4": "sha256:c63a5fe7afea93549cc412fab612a1c2e5a46844fa75c5ff4eee892b9d3bbc4e",
        "model.ckpt": "sha256:429e2c6b22a0923967459de24d67f05962b235f79cde6b032aa7ed2ffcd970ee",
    }),
    "facebook/dino-vitb16": ("f205d5d8e640a89a2b8ef0369670dfc37cc07fc2", {
        "config.json": "git:77374d76174bf4b940cc485b61568ff27fcbbc0d",
        "preprocessor_config.json": "git:f1af49d6475dc195b4fd213692eefd721389283a",
    }),
    "facebook/dinov2-with-registers-large": ("e4c89a4e05589de9b3e188688a303d0f3c04d0f3", {
        "config.json": "git:dc71d43dde3e05bd955efcfff5ae298feddbefce",
        "preprocessor_config.json": "git:ff5b47c2edcd1d3556d63c01a65d93b58b9efce1",
    }),
    "facebook/map-anything-apache": ("00f9c245bbcb60522d1ed7f9e9d88462c6e3f38a", {
        ".gitattributes": "git:a6344aac8c09253b3b630fb776ae94478aa0275b",
        "README.md": "git:568b7d23ccd4345b425b08234e60812e98a7a27c",
        "config.json": "git:750a549a1d733b14097cda7edb885a0559c0e08c",
        "model.safetensors": "sha256:fa06c0fdccefc5048e072c85935d5789b1e36b307f3859033c17f9dcb9fd5201",
    }),
    "yyfz233/Pi3": ("ae722e7039287d0c8fde9f11f197f804f44b510c", {
        ".gitattributes": "git:cbee9cdc508196884ee91e33efbfce8c220fd90c",
        "README.md": "git:73d9dd6b801120f0117a67b2959182076a71e473",
        "config.json": "git:21fc6d0b0cd68f0d269ff8bd13b934b980fd11e4",
        "main.png": "sha256:59a8ec432247b5f7775e9bb48d9ef9cee0bc806a47838ecd8758f00bfbaa2eef",
        "model.safetensors": "sha256:33580e4702ac671558aedeab1148fd08118f7ce45bdbeb99f3e3cf340062875d",
    }),
    "facebook/VGGT-1B": ("860abec7937da0a4c03c41d3c269c366e82abdf9", {
        "config.json": "git:303bf21400e2723e8ff9c0c7ceb6d86859b1ddeb",
        "model.safetensors": "sha256:f164acf60724910d8fe1578bb499d800850c7bb0948db7555c413f9fbe60467e",
    }),
}


def fetch(repo, patterns=None, **options):
    """`repo` as PINS has it: at its commit, each file checked against its hash wherever it came from (HF_ENDPOINT
    may be the mirror). One that is not the file pinned is deleted before an engine can read it, and the install
    stops. The repository's `main` is then this commit: the engines ask for `main`, offline, when they run."""
    from huggingface_hub import snapshot_download
    sha, files = PINS[repo]
    if patterns is not None:
        options["allow_patterns"] = patterns
    where = Path(snapshot_download(repo, revision=sha, **options))
    for name, expected in files.items():
        if patterns is not None and not any(fnmatch(name, p) for p in patterns):
            continue
        path = where / name
        if path.is_file() and digest(path, expected.split(":")[0]) == expected:
            continue
        # the cache's file too, not only its link: it would be taken again as it is
        for gone in {path.resolve(), path}:
            gone.unlink(missing_ok=True)
        raise SystemExit(f"{repo}/{name} is not the file pinned at {sha[:12]}: it was deleted, and the install stops")
    if "local_dir" not in options:
        refs = Path(os.environ["HF_HOME"]) / "hub" / f"models--{repo.replace('/', '--')}" / "refs"
        refs.mkdir(parents=True, exist_ok=True)
        (refs / "main").write_text(sha)
    return str(where)


def digest(path, kind):
    """A file's hash as PINS writes it: sha256 for a large file, git's blob hash for a small one."""
    h = hashlib.sha256() if kind == "sha256" else hashlib.sha1(b"blob %d\0" % path.stat().st_size)
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return f"{kind}:{h.hexdigest()}"


class Clock:
    def __init__(self):
        self.t, self.stages = time.perf_counter(), {}

    def mark(self, name):
        now = time.perf_counter()
        self.stages[name] = round(now - self.t, 1)
        self.t = now
        print(json.dumps({"done": name}), flush=True)  # Ark shows the real stage from this


def cap_vram(gb):
    import torch
    if gb and torch.cuda.is_available():
        total = torch.cuda.get_device_properties(0).total_memory
        torch.cuda.set_per_process_memory_fraction(min(1.0, gb * 2**30 / total))


def tight(a):
    """Memory is short, as measured or as the ladder decided, or shared with the whole computer as on a Mac:
    engines cut their work into smaller pieces."""
    return bool(a.vram_cap_gb) or a.offload != "none" or a.device == "mps"


def lean(torch, build, half, parts=None):
    """Builds a model as lightly as the computer allows, and says how: "fp16" or "fp32".

    Weights are mapped from the disk instead of read whole into memory, and on a graphics device, where the
    model runs in half precision anyway, its modules are built in half precision from the start. Hunyuan3D-2.1
    read its 7.4 GB checkpoint into memory and built 13 GB of full-precision modules beside it before it
    halved them: a 24 GB Mac ran out. A build that fails in half precision, or holds a value half precision
    cannot (`parts` names the modules to look over), is made again in full, still mapped."""
    load, dtype = torch.load, torch.get_default_dtype()

    def mapped(f, *args, **kw):
        if isinstance(f, (str, os.PathLike)) and "mmap" not in kw:
            try:
                return load(f, *args, mmap=True, **kw)
            except RuntimeError:  # saved in torch's old format, which cannot be mapped
                pass
        return load(f, *args, **kw)

    def finite(made):
        return all(torch.isfinite(t).all().item() for part in (parts(made) if parts else []) for t in [*part.parameters(), *part.buffers()])

    torch.load = mapped
    try:
        if half:
            torch.set_default_dtype(torch.float16)
            try:
                made = build()
                if finite(made):
                    return made, "fp16"
            except RuntimeError:  # an operation without a half-precision kernel on this device
                pass
            finally:
                torch.set_default_dtype(dtype)
            made = None
            gc.collect()
        return build(), "fp32"
    finally:
        torch.load = load
        torch.set_default_dtype(dtype)


def in_one_precision(torch, load, weights, device):
    """A diffusers pipeline in the precision its device runs, all of it. It is built in that precision, since a full
    copy first and a half one after needed both at once; but torch_dtype reaches only what the weights hold, and the
    table of frequencies in TripoSG's decoder, which PartCrafter keeps, is not in them."""
    precision = torch.float32 if device == "cpu" else torch.float16
    return load(weights, torch_dtype=precision).to(dtype=precision)


def free(torch, device):
    """What loading left behind goes back to the system before the work starts."""
    gc.collect()
    if device == "mps":
        torch.mps.empty_cache()
    elif device == "cuda":
        torch.cuda.empty_cache()


def place(pipe, offload, device):
    if offload == "model":
        pipe.enable_model_cpu_offload(device=device)
    elif offload == "sequential":
        pipe.enable_sequential_cpu_offload(device=device)
    else:
        pipe.to(device)


def hunyuan_offload(pipe, how, device):
    """Hunyuan's pipeline is not a diffusers one: its own model offload fails (it has no .components)
    and it has no layer-by-layer offload. The image encoder always moves whole: Hunyuan reads its
    parameters directly, and layer-by-layer offload leaves them on the meta device."""
    import torch
    from accelerate import cpu_offload, cpu_offload_with_hook
    _, hook = cpu_offload_with_hook(pipe.conditioner, device)
    if how == "model":
        _, hook = cpu_offload_with_hook(pipe.model, device, prev_module_hook=hook)
        cpu_offload_with_hook(pipe.vae, device, prev_module_hook=hook)
    else:
        pipe.model.register_forward_pre_hook(lambda *_: hook.offload())  # the encoder is done by then
        cpu_offload(pipe.model, device)
        cpu_offload(pipe.vae, device)
    pipe.device = torch.device(device)  # where __call__ puts its latents


HUNYUAN = {
    "mini": ("tencent/Hunyuan3D-2mini", "hunyuan3d-dit-v2-mini-turbo", "tencent/Hunyuan3D-2mini", "hunyuan3d-vae-v2-mini-turbo"),
    "2": ("tencent/Hunyuan3D-2", "hunyuan3d-dit-v2-0-turbo", "tencent/Hunyuan3D-2", "hunyuan3d-vae-v2-0-turbo"),
    # three photos: front, left, back; it shares the VAE of the full model
    "mv": ("tencent/Hunyuan3D-2mv", "hunyuan3d-dit-v2-mv-turbo", "tencent/Hunyuan3D-2", "hunyuan3d-vae-v2-0-turbo"),
    # newer code in another repository, and its one checkpoint holds the VAE too
    "2.1": ("tencent/Hunyuan3D-2.1", "hunyuan3d-dit-v2-1", None, None),
}


def views(a):
    """The other photos of a job, in the order they were given."""
    return sorted(Path(a.image).parent.glob("view-*"), key=lambda p: int(p.stem.split("-")[1]))


def hunyuan(a, clock):
    repo_id, sub, vae_repo, vae = HUNYUAN[a.variant or "mini"]
    newer = vae_repo is None
    sys.path.insert(0, str(Path(a.repo) / "hy3dshape") if newer else a.repo)
    if newer:  # it looks here before it goes to the network, and in the person's home by default
        os.environ["HY3DGEN_MODELS"] = str(Path(os.environ["HF_HOME"]) / "hy3dgen")
    import torch
    from PIL import Image
    BackgroundRemover = importlib.import_module("hy3dshape.rembg" if newer else "hy3dgen.rembg").BackgroundRemover
    Pipeline = importlib.import_module("hy3dshape.pipelines" if newer else "hy3dgen.shapegen").Hunyuan3DDiTFlowMatchingPipeline

    if a.prefetch:
        if newer:
            fetch(repo_id, [f"{sub}/*"], local_dir=Path(os.environ["HY3DGEN_MODELS"]) / repo_id)
        else:
            # Each turbo folder holds its weights twice, as .ckpt and as .safetensors. Built with use_safetensors
            # below, the engine reads only these two (hy3dgen smart_load_model, variant fp16), the turbo VAE
            # enable_flashvdm swaps in too: without the .ckpt the download is half as big (4.2 to 5.3 GB less).
            # Offline, the engine's ask for the whole folder gives what is here.
            taken = lambda folder: [f"{folder}/config.yaml", f"{folder}/model.fp16.safetensors"]
            fetch(repo_id, taken(sub))
            fetch(vae_repo, taken(vae))
        BackgroundRemover()  # rembg fetches its u2net model on first use
        return
    gpu = a.device != "cpu"
    # on the CPU first: enable_flashvdm swaps in another VAE, and two on the GPU at once ran out of 4 GB
    pipe, how = lean(torch, lambda: Pipeline.from_pretrained(
        repo_id, subfolder=sub, use_safetensors=not newer, device="cpu",  # 2.1 comes only as .ckpt: its code reads it weights-only
        dtype=torch.float16 if gpu else torch.float32), half=gpu, parts=lambda p: [p.model, p.vae, p.conditioner])
    print(json.dumps({"lean": how}), flush=True)
    if a.device == "cuda" and not newer:
        pipe.enable_flashvdm(topk_mode="merge")
    if a.offload == "none":
        pipe.to(a.device)
    else:
        hunyuan_offload(pipe, a.offload, a.device)
    free(torch, a.device)
    clock.mark("load")
    def ready(path):
        image = Image.open(path)
        if image.mode != "RGBA" or image.getextrema()[3][0] == 255:  # no real alpha: cut the background
            image = BackgroundRemover()(image.convert("RGB"))
        return image

    image = ready(a.image)
    if a.variant == "mv":
        others = views(a)
        image = {"front": image, **{side: ready(path) for side, path in zip(("left", "back"), others)}}
    clock.mark("background")
    mesh = pipe(image=image, num_inference_steps=30 if newer else 5, octree_resolution=380,  # 2.1 has no turbo weights
                num_chunks=5000 if tight(a) else 20000,  # smaller chunks = lower peak memory
                generator=torch.manual_seed(a.seed), output_type="trimesh")[0]
    clock.mark("generate")
    mesh.export(a.out)
    clock.mark("export")


def triposg(a, clock):
    root = Path(a.repo)
    sys.path[:0] = [str(root), str(root / "scripts")]
    import numpy as np
    import torch
    import trimesh
    from huggingface_hub import snapshot_download

    if a.prefetch:
        fetch("VAST-AI/TripoSG")
        fetch("briaai/RMBG-1.4", MIXIN)
        return
    weights, rmbg_dir = snapshot_download("VAST-AI/TripoSG"), snapshot_download("briaai/RMBG-1.4")  # offline: the pinned
    # diso (the flash decoder's marching cubes) is a CUDA extension with no Windows wheels; without it
    # TripoSG runs its own hierarchical decoder (scikit-image marching cubes) and never touches DiffDMC
    sys.modules["diso"] = types.SimpleNamespace(DiffDMC=None)
    from briarmbg import BriaRMBG
    from image_process import prepare_image
    from triposg.pipelines.pipeline_triposg import TripoSGPipeline

    if a.device != "cuda":  # image_process.py calls .cuda() on its tensors
        torch.Tensor.cuda = lambda t, *_, **__: t.to(a.device)
        # inference_utils.py asks for device='cuda' outright, in float16, which max_pool3d may not do on a CPU
        zeros = torch.zeros
        torch.zeros = lambda *s, **k: zeros(*s, **({**k, "device": a.device, "dtype": torch.float32}
                                                   if k.get("device") == "cuda" else k))
    # TripoSG does not declare its stage order, which diffusers needs to offload one stage at a time
    TripoSGPipeline.model_cpu_offload_seq = "image_encoder_dinov2->transformer->vae"
    rmbg = BriaRMBG.from_pretrained(rmbg_dir).to(a.device).eval()
    pipe = in_one_precision(torch, TripoSGPipeline.from_pretrained, weights, a.device)
    place(pipe, a.offload, a.device)
    if tight(a):  # the decoder asks about 17M grid points 50K at a time; at 2 GB that ran out of memory
        pipe.vae._decode = functools.partial(pipe.vae._decode, num_chunks=10000)
    free(torch, a.device)
    clock.mark("load")
    with torch.no_grad():
        img = prepare_image(a.image, bg_color=np.array([1.0, 1.0, 1.0]), rmbg_net=rmbg)
        clock.mark("background")
        out = pipe(image=img, generator=torch.Generator().manual_seed(a.seed),
                   num_inference_steps=50, guidance_scale=7.0, use_flash_decoder=False).samples[0]
    clock.mark("generate")
    trimesh.Trimesh(out[0].astype(np.float32), np.ascontiguousarray(out[1])).export(a.out)
    clock.mark("export")


# mesh-kit's PART_COLOURS (threemf.ts): the colours a part shows in the view and in a slicer
PART_COLOURS = ["#F2F2F2", "#1F1F1F", "#D93B3B", "#2F6FD6", "#E8B11C", "#3BA55C", "#8E44AD", "#E67E22"]


def coloured_parts(meshes):
    """The parts PartCrafter made, the biggest first as the base, each with its colour. One it could not
    decode comes as None and is left out, an empty one too; none at all is a failed run."""
    kept = sorted((m for m in meshes if m is not None and len(m.faces)), key=lambda m: m.area, reverse=True)
    if not kept:
        raise RuntimeError("PartCrafter decoded none of its parts")
    return [(m, PART_COLOURS[i % len(PART_COLOURS)]) for i, m in enumerate(kept)]


def linear(colour):
    """#RRGGBB as glTF's baseColorFactor wants it: linear light, as mesh-kit's writeGlb writes it."""
    channel = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return [round(channel(int(colour[k:k + 2], 16) / 255), 6) for k in (1, 3, 5)]


def part_scene(parts):
    """One mesh per part, each with a material of its colour: the app shows the parts in those colours."""
    import trimesh
    from trimesh.visual.material import PBRMaterial
    scene = trimesh.Scene()
    for i, (mesh, colour) in enumerate(parts, 1):
        material = PBRMaterial(name=f"part-{i}", baseColorFactor=[*linear(colour), 1.0], metallicFactor=0.0, roughnessFactor=0.6)
        mesh.visual = trimesh.visual.TextureVisuals(material=material)
        scene.add_geometry(mesh, node_name=f"part-{i}", geom_name=f"part-{i}")
    return scene


def parts_together(a, clock, code, load, weights, picture, count, **asked):
    """The run PartCrafter and FlexPart, which is built on it, share: `count` parts of one picture made together.
    `code` is the pipeline's module, `load` makes the pipeline, `picture` gives the picture it wants."""
    import torch

    # the pipeline swallows whatever a part's surface fails with and gives None: kept here, so that a card out of
    # memory is heard by the program, which tries again with less on the card
    surface, lost = code.hierarchical_extract_geometry, []

    def heard(*given, **named):
        try:
            return surface(*given, **named)
        except Exception as e:
            lost.append(e)
            raise
    code.hierarchical_extract_geometry = heard

    if a.device != "cuda":  # TripoSG's decoder, which both keep, asks for device='cuda' outright (inference_utils.py)
        zeros = torch.zeros
        torch.zeros = lambda *s, **k: zeros(*s, **({**k, "device": a.device, "dtype": torch.float32}
                                                   if k.get("device") == "cuda" else k))
    pipe = in_one_precision(torch, load, weights, a.device)
    # neither declares its stage order, which diffusers needs to offload one stage at a time
    type(pipe).model_cpu_offload_seq = "image_encoder_dinov2->transformer->vae"
    place(pipe, a.offload, a.device)
    if tight(a):  # each part's surface is asked about 50K points at a time, as TripoSG's
        pipe.vae._decode = functools.partial(pipe.vae._decode, num_chunks=10000)
    free(torch, a.device)
    clock.mark("load")
    with torch.no_grad():
        img = picture()
        clock.mark("background")
        # their own scripts' settings: 1024 tokens a part, and the octree let grow as far as a part needs
        meshes = pipe(image=[img] * count, attention_kwargs={"num_parts": count}, num_tokens=1024,
                      generator=torch.Generator().manual_seed(a.seed), num_inference_steps=50, guidance_scale=7.0,
                      max_num_expanded_coords=int(1e9), **asked).meshes
    if lost and (len(lost) == count or any("out of memory" in str(e).lower() for e in lost)):
        raise lost[0]
    for e in lost:
        print(f"a part has no surface: {e}", flush=True)
    clock.mark("generate")
    return meshes


def partcrafter(a, clock):
    """One picture to an object of --parts separate parts, made together (PartCrafter, built on TripoSG)."""
    sys.path.insert(0, a.repo)  # its weights' model_index.json names its classes as src.…
    import numpy as np
    from huggingface_hub import snapshot_download

    if a.prefetch:
        fetch("wgsxm/PartCrafter")
        fetch("briaai/RMBG-1.4", MIXIN)
        return
    weights, rmbg_dir = snapshot_download("wgsxm/PartCrafter"), snapshot_download("briaai/RMBG-1.4")  # offline: the pinned
    # torch_cluster samples points for the encoder, which only training runs: a compiled extension with no
    # wheels for this torch, imported by the VAE's module all the same
    sys.modules["torch_cluster"] = types.SimpleNamespace(fps=None)
    from src.models.briarmbg import BriaRMBG
    from src.pipelines import pipeline_partcrafter as code
    from src.utils.image_utils import prepare_image

    rmbg = BriaRMBG.from_pretrained(rmbg_dir).to(a.device).eval()
    picture = lambda: prepare_image(a.image, bg_color=np.array([1.0, 1.0, 1.0]), rmbg_net=rmbg, device=a.device)
    meshes = parts_together(a, clock, code, code.PartCrafterPipeline.from_pretrained, weights, picture, a.parts)
    part_scene(coloured_parts(meshes)).export(a.out)
    clock.mark("export")


def places(text):
    """--points: "0.25,0.5;0.7,0.2" is two places on the picture, as shares of its width and height."""
    found = [tuple(float(v) for v in one.split(",")) for one in text.split(";")]
    # 16: the model tells 32 parts apart, and a run makes each twice, with the picture and without
    if len(found) > 16 or any(len(one) != 2 or not all(0 <= v <= 1 for v in one) for one in found):
        raise ValueError(f"not places on a picture: {text}")
    return found


def squared(picture, points, spare=0.1):
    """The subject in the middle of a white square with `spare` of its size on each side, as PartCrafter's
    prepare_image has it: the encoder cuts an eighth off what it is given. The points move with the subject."""
    from PIL import Image
    whole = picture.convert("RGBA")
    left, top, right, bottom = whole.getchannel("A").getbbox() or (0, 0, *whole.size)
    width, height = right - left, bottom - top
    side = round(max(width, height) * (1 + 2 * spare))
    x, y = (side - width) // 2, (side - height) // 2
    square = Image.new("RGBA", (side, side), "white")
    square.alpha_composite(whole.crop((left, top, right, bottom)), (x, y))
    on = lambda share, size, start, moved: min(max((share * size - start + moved) / side, 0), 1)
    return square.convert("RGB"), [(on(px, whole.width, left, x), on(py, whole.height, top, y)) for px, py in points]


def flexpart(a, clock):
    """One picture to the parts pointed at on it with --points (FlexPart, built on PartCrafter)."""
    sys.path.insert(0, a.repo)
    from huggingface_hub import snapshot_download

    if a.prefetch:
        own = fetch("gucci233/FlexPart")
        # the settings of its transformer are in its code; diffusers looks for them beside the weights
        shutil.copyfile(Path(a.repo) / "configs" / "flexpart_inference.json", Path(own) / "config.json")
        fetch("VAST-AI/TripoSG", ["vae/*", "image_encoder_dinov2/*", "feature_extractor_dinov2/*", "scheduler/*"])
        return
    base = snapshot_download("VAST-AI/TripoSG")  # offline: the pinned
    # imported by its modules and never called in a run: training's sampler and a clean-up that is off
    sys.modules["torch_cluster"] = types.SimpleNamespace(fps=None)
    sys.modules["kiui.mesh_utils"] = types.SimpleNamespace(clean_mesh=None, decimate_mesh=None)
    from PIL import Image
    from src.pipelines import pipeline_flexpart as code
    from src.schedulers import RectifiedFlowScheduler

    def load(own, **how):
        net = code.FlexPartDiTModel.from_pretrained(own, **how)
        if a.offload == "sequential":
            # it reads the numbers of these tables, one row each, without calling them, and only a call brings a layer to the card
            for name in [n for n, _ in net.named_children() if n.startswith("null_")]:
                row = getattr(net, name).weight.detach().to(a.device)
                delattr(net, name)
                setattr(net, name, types.SimpleNamespace(weight=row))
        return code.FlexPartPipeline(
            transformer=net,
            vae=code.TripoSGVAEModel.from_pretrained(base, subfolder="vae", **how),
            image_encoder_dinov2=code.Dinov2Model.from_pretrained(base, subfolder="image_encoder_dinov2", **how),
            feature_extractor_dinov2=code.BitImageProcessor.from_pretrained(base, subfolder="feature_extractor_dinov2"),
            scheduler=RectifiedFlowScheduler.from_pretrained(base, subfolder="scheduler"))

    img, points = squared(Image.open(a.image), a.points)
    meshes = parts_together(a, clock, code, load, snapshot_download("gucci233/FlexPart"), lambda: img, len(points), points_prompt=points)
    # in the order they were pointed at, each in the colour its dot has on the page
    kept = [(m, PART_COLOURS[i % len(PART_COLOURS)]) for i, m in enumerate(meshes) if m is not None and len(m.faces)]
    if not kept:
        raise RuntimeError("FlexPart decoded none of its parts")
    part_scene(kept).export(a.out)
    clock.mark("export")


def near_surface(torch, ask, cells, reach, step=3):
    """What `ask` says at every point of a cube from -reach to reach, `cells` to a side: asked at each `step`-th
    point, then again only where the surface may pass. Between the rest it is drawn straight."""
    from torch.nn import functional as F
    few, size = cells // step, 2 * reach
    cells = few * step
    every = torch.arange(few + 1)
    rough = ask(torch.cartesian_prod(every, every, every) * (size / few) - reach).reshape(1, 1, few + 1, few + 1, few + 1)
    # where the values around change by as much as they are from the surface, it may pass unseen: a wall thinner than a step.
    # Around, for in the very cell of such a wall both sides may read the same
    change = F.max_pool3d(F.max_pool3d(rough, 2, 1) + F.max_pool3d(-rough, 2, 1), 3, 1, 1)
    crossed = (-F.max_pool3d(-rough.abs(), 2, 1) <= change)[0, 0]
    whole = F.interpolate(rough, size=cells + 1, mode="trilinear", align_corners=True)[0, 0]
    cell = (torch.arange(cells + 1) // step).clamp(max=few - 1)
    near = crossed[cell][:, cell][:, :, cell].nonzero(as_tuple=True)
    whole[near] = ask(torch.stack(near, 1) * (size / cells) - reach)
    return whole


STEP1X = "Step1X-3D-Geometry-1300m"  # the shape alone: its colours need 27 GB on the card


def step1x_code():
    """Step1X-3D's classes, without what only training or a caption needs, and without volume_decoders.py: that one file of
    an Apache 2.0 repository carries Tencent's non-commercial license. `near_surface` does its work here."""
    quiet = types.SimpleNamespace(rank_zero_debug=lambda *_, **__: None, rank_zero_info=lambda *_, **__: None, rank_zero_only=lambda f: f)
    stand_ins = {"pytorch_lightning": types.ModuleType("pytorch_lightning"), "pytorch_lightning.utilities": types.ModuleType("utilities"),
                 "pytorch_lightning.utilities.rank_zero": quiet,
                 "step1x3d_geometry.data": types.ModuleType("data"), "step1x3d_geometry.systems": types.ModuleType("systems"),
                 "step1x3d_geometry.models.conditional_encoders.t5_encoder": types.SimpleNamespace(T5Encoder=None),
                 "step1x3d_geometry.models.autoencoders.volume_decoders": types.SimpleNamespace(HierarchicalVolumeDecoder=object, VanillaVolumeDecoder=object)}
    sys.modules.update(stand_ins)
    from step1x3d_geometry.models.pipelines.pipeline import Step1X3DGeometryPipeline
    from step1x3d_geometry.models.conditional_encoders.dinov2_with_registers import modeling_dinov2_with_registers as encoder
    # random values before the real ones are read over them: written for older libraries, it stops on ours
    encoder.Dinov2WithRegistersPreTrainedModel._init_weights = lambda *_: None
    Step1X3DGeometryPipeline.check_inputs = lambda *_, **__: None  # it turns away the opened picture it is written to take
    # it calls these two past the hooks that would bring them to the card, and both are small: they stay on it
    Step1X3DGeometryPipeline._exclude_from_cpu_offload = ["visual_encoder", "vae"]
    return Step1X3DGeometryPipeline


def step1x(a, clock):
    """One picture to one closed shape, with no colour (the first stage of Step1X-3D)."""
    sys.path.insert(0, a.repo)
    if a.prefetch:
        fetch("stepfun-ai/Step1X-3D", [f"{STEP1X}/*"])
        fetch("facebook/dinov2-with-registers-large", ["*.json"])  # its picture encoder's config
        return
    import numpy as np
    import torch
    import trimesh
    from huggingface_hub import snapshot_download
    from PIL import Image
    from skimage import measure

    pipe = in_one_precision(torch, step1x_code(), str(Path(snapshot_download("stepfun-ai/Step1X-3D")) / STEP1X), a.device)
    pipe.vae.float()  # half precision is too coarse for where a point is
    # layer by layer whichever step of the ladder it is: 2 GB on the card in 85 s, and its one big stage moved whole took 4.5
    place(pipe, "none" if a.offload == "none" else "sequential", a.device)
    free(torch, a.device)
    clock.mark("load")
    picture = Image.open(a.image).convert("RGBA")
    picture.putpixel((0, 0), (255, 255, 255, 0))  # with no clear pixel at all it would cut the background once more, with a model of its own
    with torch.no_grad():
        latents = pipe(picture, generator=torch.Generator().manual_seed(a.seed), num_inference_steps=50, guidance_scale=7.5, output_type="latent").mesh
        shape = pipe.vae.decode(latents.float())
        at_once = 10000 if tight(a) else 65536
        values = near_surface(torch, lambda points: torch.cat([pipe.vae.query(p[None].to(shape), shape)[0, :, 0].cpu() for p in points.split(at_once)]), 384, 1.05)
    clock.mark("generate")
    points, faces, _, _ = measure.marching_cubes(values.numpy(), 0)
    trimesh.Trimesh(points * (2.1 / (len(values) - 1)) - 1.05, faces[:, ::-1]).export(a.out)
    clock.mark("export")


def triposr(a, clock):
    """Deterministic (no sampling), so --seed does not apply. Mirrors upstream run.py."""
    sys.path.insert(0, a.repo)
    import rembg

    if a.prefetch:
        # one file at a time: huggingface_hub 0.17 marks symlinks as supported before it tests them, so a
        # parallel download made a symlink anyway and failed on Windows without Developer Mode (WinError 1314)
        fetch("stabilityai/TripoSR", max_workers=1)
        fetch("facebook/dino-vitb16", ["*.json"], max_workers=1)  # the encoder's config
        rembg.new_session()  # fetches u2net
        return
    import numpy as np
    import torch
    from PIL import Image
    # torchmcubes needs nvcc + MSVC to build on Windows; TripoSR only calls its marching_cubes
    sys.modules["torchmcubes"] = types.SimpleNamespace(marching_cubes=lambda vol, level: tuple(
        torch.from_numpy(x) for x in mc_xyz(vol.detach().cpu().numpy(), level)))
    from tsr.system import TSR
    from tsr.utils import remove_background, resize_foreground, to_gradio_3d_orientation

    # mapped from the disk, in full precision: TripoSR runs in it
    model, _ = lean(torch, lambda: TSR.from_pretrained("stabilityai/TripoSR", config_name="config.yaml", weight_name="model.ckpt"), half=False)
    model.renderer.set_chunk_size(2048 if tight(a) else 8192)  # smaller chunks = lower peak memory
    model.to(a.device)
    free(torch, a.device)
    clock.mark("load")
    image = resize_foreground(remove_background(Image.open(a.image), rembg.new_session()), 0.85)
    image = np.array(image).astype(np.float32) / 255.0
    image = image[:, :, :3] * image[:, :, 3:4] + (1 - image[:, :, 3:4]) * 0.5
    image = Image.fromarray((image * 255.0).astype(np.uint8))
    clock.mark("background")
    with torch.no_grad():
        codes = model([image], device=a.device)
    mesh = model.extract_mesh(codes, True, resolution=256)[0]
    mesh.fix_normals()  # the stand-in may wind triangles the other way round; a print needs them outward
    mesh = to_gradio_3d_orientation(mesh)  # TripoSR stands on Z, a GLB on Y: read as it came, the model lay on its side
    mesh.apply_transform(np.diag([-1.0, 1.0, -1.0, 1.0]))  # and showed its back to the front: a half turn about y
    clock.mark("generate")
    mesh.export(a.out)
    clock.mark("export")


# Weights, for models MapAnything only hosts the wrapper in its code, and what of the
# weights' repository is read when not all of it.
PHOTOS = {
    "": ("facebook/map-anything-apache", None, None),  # the Apache 2.0 weights
    "pi3": ("yyfz233/Pi3", "Pi3Wrapper", None),
    "vggt": ("facebook/VGGT-1B", "VGGTWrapper", MIXIN),
}


def encoder_from_the_repo():
    """VGGT and MapAnything ask torch.hub for their encoder: dinov2's code as its `main` is that day, and for VGGT
    1.1 GB of weights that its own then replace. Pi3 takes the same encoder from MapAnything's code, which is
    pinned and already here: so do they."""
    import torch
    from mapanything.models.external.dinov2.hub import backbones
    torch.hub.load = lambda repo, name, **_: getattr(backbones, name)(pretrained=False)


CUTTER = "isnet-general-use"  # a second a photo on a processor, where BiRefNet takes many; what it leaves is looked at through all the photos


def upright_pngs(paths, folder):
    """The photos as the models read them: MapAnything passes over a .webp without a word."""
    from PIL import Image, ImageOps
    made = []
    for i, path in enumerate(paths):
        made.append(str(Path(folder) / f"{i:03}.png"))
        ImageOps.exif_transpose(Image.open(path)).convert("RGB").save(made[-1])
    return made


def things(pictures, folder):
    """Which pixels of each photo are the thing. The models need the whole photo to know where it was taken
    from, but the table and the walls are not to be printed: with them in, the thing was lost in the room."""
    import rembg
    from PIL import Image
    from mapanything.utils.image import load_images
    session, masks = rembg.new_session(CUTTER), []
    for path in pictures:
        masks.append(str(Path(folder) / f"mask-{Path(path).name}"))
        rembg.remove(Image.open(path), session=session, only_mask=True).convert("RGB").save(masks[-1])
    # through the models' own resize and crop: a pixel of the mask stays a pixel of the photo
    found = [view["img"][0, 0].numpy() > 0.5 for view in load_images(masks, norm_type="identity")]
    return found if any(m.any() for m in found) else [~m for m in found]  # no one thing in any: a room is wanted whole


def points_of(view, thing):
    """A photo's points on the thing, and the way from each to its camera. Not the thing's very edge nor where the
    depth jumps, as a pixel there lies between the thing and what is behind it. The model's own doubt is no reason
    to drop one: it doubts what is thin, and a teapot lost its handle."""
    from mapanything.utils.geometry import depth_edge
    from scipy.ndimage import binary_erosion
    of = lambda name: view[name][0].float().cpu().numpy()
    keep = binary_erosion(thing, iterations=2) & ~depth_edge(of("depth_along_ray").squeeze(-1), rtol=0.03)
    if "mask" in view:
        keep &= of("mask").squeeze(-1) > 0
    points = of("pts3d")[keep]
    return points, of("cam_trans") - points


def halved(part, kind, full):
    """8 GB of a card hold MapAnything and VGGT only so. `part`, most of the weights, computes in half precision
    anyway: now it holds them so too, which moves the depth by 0.1 to 0.3 %. It leaves the card once done, and
    `full` gives what it made to the rest of the model as that expects it."""
    part.to(kind)
    part.register_forward_hook(lambda _, __, made: (part.cpu(), full(made))[1])


def by_wrapper(a):
    import torch
    from mapanything.utils.image import load_images

    if a.device != "cuda":  # all the wrappers ask of a card is whether it knows bfloat16; without one they run in full precision
        torch.cuda.get_device_capability = lambda *_: (8, 0)
    module = importlib.import_module(f"mapanything.models.external.{a.variant}")
    model = getattr(module, PHOTOS[a.variant][1])(name=a.variant, torch_hub_force_reload=False).eval()
    if a.variant == "vggt" and a.device == "cuda":
        model.model.point_head = model.model.track_head = None  # nobody reads what they make
        halved(model.model.aggregator, model.dtype, lambda out: ([layer.float() for layer in out[0]], out[1]))
    model.to(a.device)

    def run(pictures):
        pictures = load_images(pictures, norm_type="identity")  # these models normalise for themselves
        for view in pictures:
            view["img"] = view["img"].to(a.device)
        with torch.no_grad():
            return model(pictures)
    return run


def by_mapanything(a):
    import torch
    from mapanything.models import MapAnything
    from mapanything.utils.image import load_images

    model = MapAnything.from_pretrained(PHOTOS[""][0])
    if a.device == "cuda":
        halved(model.encoder, torch.bfloat16, lambda made: dataclasses.replace(made, features=made.features.float()))
    model.to(a.device)
    return lambda pictures: model.infer(load_images(pictures), memory_efficient_inference=True, minibatch_size=1, use_amp=a.device == "cuda",
                                        amp_dtype="bf16", apply_mask=True, mask_edges=True)


def standing(points, turns):
    """As a GLB stands, up on +y and its front to +z, from how the cameras were turned (quaternions, x y z w, in
    OpenCV's axes: y down, z away). Each model has a camera of its own to measure from (Pi3's is not the first),
    and a person looks down at a thing on a table: up is what the cameras hold up between them, and the front
    is where the first one stood. From straight above, that is the foot of the photo."""
    import numpy as np
    x, y, z, w = np.asarray(turns, dtype=np.float64).T
    down = np.stack([2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)], 1)
    ahead = np.stack([2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)], 1)
    unit = lambda v: v / np.linalg.norm(v)
    up = unit(-down.mean(0))
    level = lambda v: v - up * (v @ up)
    front = level(-ahead[0])
    front = unit(front if np.linalg.norm(front) > 0.3 else level(down[0]))
    return points @ np.stack([np.cross(up, front), up, front]).T


def photos(a, clock):
    """Several photos of one thing from any sides: a model's points, then a surface through them."""
    sys.path.insert(0, a.repo)
    import numpy as np
    import open3d as o3d
    import trimesh

    if a.prefetch:
        import rembg
        fetch(PHOTOS[a.variant][0], PHOTOS[a.variant][2])
        rembg.new_session(CUTTER)  # fetches it
        return
    import torch
    encoder_from_the_repo()
    run = (by_wrapper if a.variant else by_mapanything)(a)
    clock.mark("load")
    with tempfile.TemporaryDirectory() as folder:
        pictures = upright_pngs((Path(a.image), *views(a)), folder)
        thing = things(pictures, folder)
        clock.mark("background")
        found = run(pictures)
    seen = [points_of(view, mask) for view, mask in zip(found, thing)]
    turns = np.stack([view["cam_quats"][0].float().cpu().numpy() for view in found])
    points, outside = (standing(np.concatenate(part).astype(np.float64), turns) for part in zip(*seen))
    del run, found
    free(torch, a.device)
    clock.mark("generate")
    cloud = o3d.geometry.PointCloud(o3d.utility.Vector3dVector(points))
    # A photo sees the outside, and the normals below keep to the side given here. Told from their neighbours
    # alone, those of a thin handle came out inside out, and the surface ran off it in a chimney.
    cloud.normals = o3d.utility.Vector3dVector(outside)
    span = float(np.linalg.norm(cloud.get_max_bound() - cloud.get_min_bound()))
    cloud = cloud.voxel_down_sample(span / 300)
    cloud, _ = cloud.remove_statistical_outlier(nb_neighbors=24, std_ratio=2.0)
    cloud.estimate_normals(o3d.geometry.KDTreeSearchParamHybrid(radius=span / 60, max_nn=40))
    # Closed all round, over the side no photo saw too: a print is a body. On one thread, 7 seconds: more of
    # them wait for each other, 4 took 24 seconds and 12 took minutes on a computer busy with something else.
    skin, _ = o3d.geometry.TriangleMesh.create_from_point_cloud_poisson(cloud, depth=8, n_threads=1)
    mesh = trimesh.Trimesh(np.asarray(skin.vertices), np.asarray(skin.triangles), process=False)
    mesh = max(mesh.split(only_watertight=False), key=lambda body: len(body.faces))
    clock.mark("surface")
    mesh.export(a.out)
    clock.mark("export")


def tidy(picture):
    """Specks the cut left around the subject become crumbs floating in the model: they go. What stays
    is measured, because a subject cut by the frame or lost in the picture makes a poor model."""
    import numpy as np
    from PIL import Image
    from scipy import ndimage

    pixels = np.array(picture)
    solid = pixels[..., 3] > 127
    groups, count = ndimage.label(solid, structure=np.ones((3, 3)))
    sizes = np.bincount(groups.ravel(), minlength=count + 1)[1:]
    if not count:
        return picture, {"share": 0, "pieces": 0, "edges": 0}
    big = 1 + np.flatnonzero(sizes >= sizes.max() * 0.02)
    kept = np.isin(groups, big)
    pixels[..., 3][~ndimage.binary_dilation(kept, iterations=3)] = 0  # the soft rim around what stays stays
    rim = (kept[0].any(), kept[-1].any(), kept[:, 0].any(), kept[:, -1].any())
    return Image.fromarray(pixels), {"share": round(float(kept.mean()), 4), "pieces": len(big), "edges": int(sum(rim))}


def cut(a, clock):
    """The background off, as a step of its own: Ark does this once for every engine, with BiRefNet
    (MIT). All engines keep the alpha of an RGBA picture."""
    import rembg
    from PIL import Image, ImageOps

    session = rembg.new_session("birefnet-general")  # about 1 GB on first use
    if a.prefetch:
        return
    clock.mark("load")
    # a phone stores which way is up beside the picture, and the models read only the picture
    picture = ImageOps.exif_transpose(Image.open(a.image)).convert("RGB")
    picture, subject = tidy(rembg.remove(picture, session=session).convert("RGBA"))
    picture.save(a.out)
    Path(a.out).with_suffix(".json").write_text(json.dumps(subject))
    clock.mark("cut")


def mc_xyz(vol, level):
    """Marching cubes in torchmcubes' convention: it reads vol[z][y][x] and returns vertices as (x, y, z),
    the array axes reversed. scikit-image returns them in array order."""
    from skimage import measure
    verts, faces, _, _ = measure.marching_cubes(vol, level)
    return verts[:, ::-1].copy(), faces.astype("int64")


def stop_with_parent(getppid=os.getppid, wait=time.sleep, end=os._exit):
    """An engine whose program has gone stops too: nobody would take its result or stop it, and it would hold
    its memory meanwhile. On Windows the job it runs in ends it."""
    parent = getppid()
    while True:
        wait(2)
        if getppid() != parent:
            end(1)
            return


def check(a):
    """Can torch compute on the device at all? Prints what a failure report needs."""
    import torch
    print("torch", torch.__version__, "| built for CUDA", torch.version.cuda,
          "| CUDA available", torch.cuda.is_available())
    if a.device == "cuda":
        print(torch.cuda.get_device_name(0), "| capability", torch.cuda.get_device_capability(0),
              "| kernels for", torch.cuda.get_arch_list())
    # a torch without kernels for this card ("no kernel image is available") fails here
    print("sum on", a.device, (torch.ones(8, device=a.device) * 2).sum().item())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("model", choices=["hunyuan", "triposg", "partcrafter", "flexpart", "step1x", "triposr", "cut", "photos"])
    ap.add_argument("--variant", default="", help="which weights of the family")
    ap.add_argument("--repo", required=True)
    ap.add_argument("--check", action="store_true", help="only test that torch works on --device")
    ap.add_argument("--prefetch", action="store_true")
    ap.add_argument("--image")
    ap.add_argument("--out")
    ap.add_argument("--device", default="cuda")
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--vram-cap-gb", type=float, default=0)
    ap.add_argument("--offload", choices=["none", "model", "sequential"], default="none")
    ap.add_argument("--parts", type=int, choices=range(1, 17), default=4, help="PartCrafter: how many parts")
    ap.add_argument("--points", type=places, help="FlexPart: where its parts are, x,y;x,y as shares of the picture")
    a = ap.parse_args()
    if os.name != "nt":
        threading.Thread(target=stop_with_parent, daemon=True).start()
    if a.check:
        return check(a)
    if a.model == "flexpart" and not (a.prefetch or a.points):
        ap.error("flexpart needs --points")
    if not a.prefetch:
        cap_vram(a.vram_cap_gb)
    clock = Clock()
    {"hunyuan": hunyuan, "triposg": triposg, "partcrafter": partcrafter, "flexpart": flexpart, "step1x": step1x, "triposr": triposr, "cut": cut, "photos": photos}[a.model](a, clock)
    if a.prefetch:
        return
    import torch
    peak = torch.cuda.max_memory_allocated() // 2**20 if torch.cuda.is_available() else None
    print(json.dumps({"stages": clock.stages, "torch_peak_mb": peak}))


if __name__ == "__main__":
    main()
