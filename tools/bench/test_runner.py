"""The adapters' own logic, with the engines replaced by small stand-ins: what they ask for, not what the
models do. Real runs are tools/bench.

uv run --no-project --python 3.12 --with pytest --with numpy --with scipy --with pillow pytest -q test_runner.py"""

import json
import sys
import types
from argparse import Namespace
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

import runner


class Clock:
    def mark(self, name):
        pass


def args(**given):
    return Namespace(**{"repo": "repo", "variant": "", "prefetch": False, "image": "in.png", "out": "out.glb", "device": "cuda",
                        "seed": 7, "vram_cap_gb": 0, "offload": "none", "parts": 4, "points": None, **given})


def picture(*blocks, size=100):
    """An RGBA picture, with solid blocks given as (top, left, bottom, right)."""
    pixels = np.zeros((size, size, 4), dtype=np.uint8)
    for top, left, bottom, right in blocks:
        pixels[top:bottom, left:right] = (200, 100, 50, 255)
    return Image.fromarray(pixels)


def test_specks_around_the_subject_go_and_the_subject_is_measured():
    tidied, subject = runner.tidy(picture((30, 30, 70, 70), (5, 5, 7, 7)))
    alpha = np.array(tidied)[..., 3]
    assert alpha[50, 50] == 255
    assert alpha[6, 6] == 0, "the speck must be gone"
    assert subject == {"share": 0.16, "pieces": 1, "edges": 0}


def test_two_real_pieces_stay_and_a_frame_that_cuts_the_subject_is_seen():
    _, subject = runner.tidy(picture((0, 0, 60, 40), (40, 60, 100, 100)))
    assert subject["pieces"] == 2
    assert subject["edges"] == 4


def test_a_soft_edge_of_what_stays_stays():
    pixels = np.array(picture((30, 30, 70, 70)))
    pixels[29, 30:70, 3] = 80  # the matte fades out here
    tidied, _ = runner.tidy(Image.fromarray(pixels))
    assert np.array(tidied)[29, 50, 3] == 80


def test_an_empty_picture_says_so():
    assert runner.tidy(picture())[1] == {"share": 0, "pieces": 0, "edges": 0}


@pytest.fixture
def hunyuan21(tmp_path, monkeypatch):
    """Hunyuan's two packages and torch as stand-ins that remember how they were called."""
    calls = {}
    torch = FakeTorch()
    torch.manual_seed = lambda seed: seed
    torch.cuda = types.SimpleNamespace(empty_cache=lambda: calls.update(freed="cuda"))
    torch.mps = types.SimpleNamespace(empty_cache=lambda: calls.update(freed="mps"))
    part = types.SimpleNamespace(parameters=lambda: [], buffers=lambda: [])

    class Pipeline:
        device = None
        model = vae = conditioner = part

        @classmethod
        def from_pretrained(cls, repo, **options):
            calls["load"] = (repo, options)
            calls["built_in"] = torch.get_default_dtype()
            return cls()

        def enable_flashvdm(self, **_):
            calls["flashvdm"] = True

        def to(self, device):
            calls["to"] = device

        def __call__(self, **options):
            calls["run"] = options
            return [types.SimpleNamespace(export=lambda path: calls.update(exported=path))]

    def module(name, **parts):
        monkeypatch.setitem(sys.modules, name, types.SimpleNamespace(**parts))

    module("hy3dshape.pipelines", Hunyuan3DDiTFlowMatchingPipeline=Pipeline)
    module("hy3dshape.rembg", BackgroundRemover=lambda: (lambda image: image))
    monkeypatch.setitem(sys.modules, "hy3dshape", types.ModuleType("hy3dshape"))
    monkeypatch.setitem(sys.modules, "torch", torch)
    module("huggingface_hub", snapshot_download=lambda repo, **options: calls.setdefault("downloads", []).append((repo, options)))
    # what it fetches, as it asks for it: fetch's own checks have tests of their own
    monkeypatch.setattr(runner, "fetch", lambda repo, patterns=None, **options: calls.setdefault("downloads", []).append((repo, {"allow_patterns": patterns, **options})))
    monkeypatch.setenv("HF_HOME", str(tmp_path))
    monkeypatch.setattr(sys, "path", list(sys.path))
    image = tmp_path / "in.png"
    picture((30, 30, 70, 70)).save(image)
    calls["image"] = str(image)
    return calls


def test_hunyuan_2_1_reads_its_own_code_and_no_turbo_parts(hunyuan21):
    runner.hunyuan(args(variant="2.1", image=hunyuan21["image"], repo="pack/repo"), Clock())
    repo, options = hunyuan21["load"]
    assert repo == "tencent/Hunyuan3D-2.1"
    assert options["subfolder"] == "hunyuan3d-dit-v2-1"
    assert options["use_safetensors"] is False, "it comes only as .ckpt"
    assert "flashvdm" not in hunyuan21, "it has no turbo VAE"
    assert hunyuan21["run"]["num_inference_steps"] == 30
    assert hunyuan21["exported"] == "out.glb"
    assert str(Path("pack/repo/hy3dshape")) in sys.path


def test_short_memory_cuts_the_work_into_smaller_pieces(hunyuan21):
    runner.hunyuan(args(variant="2.1", image=hunyuan21["image"]), Clock())
    assert hunyuan21["run"]["num_chunks"] == 20000
    assert not runner.tight(args())
    assert runner.tight(args(offload="model")) and runner.tight(args(vram_cap_gb=4))
    assert runner.tight(args(device="mps")), "a Mac's graphics memory is the whole computer's"


def test_hunyuan_is_built_in_half_on_a_graphics_device_and_in_full_on_the_processor(hunyuan21, capsys):
    runner.hunyuan(args(variant="2.1", image=hunyuan21["image"], device="mps"), Clock())
    assert hunyuan21["built_in"] == "half"
    assert hunyuan21["freed"] == "mps", "what loading left goes back before the work"
    assert '{"lean": "fp16"}' in capsys.readouterr().out
    runner.hunyuan(args(variant="2.1", image=hunyuan21["image"], device="cpu"), Clock())
    assert hunyuan21["built_in"] == "full"
    assert sys.modules["torch"].get_default_dtype() == "full"


def test_hunyuan_2_1_stays_inside_the_pack(hunyuan21, tmp_path):
    runner.hunyuan(args(variant="2.1", prefetch=True, repo="pack/repo"), Clock())
    repo, options = hunyuan21["downloads"][0]
    assert repo == "tencent/Hunyuan3D-2.1"
    assert options["allow_patterns"] == ["hunyuan3d-dit-v2-1/*"]
    assert Path(options["local_dir"]).is_relative_to(tmp_path), "never into the person's home"


@pytest.mark.parametrize("variant", ["mini", "2", "mv"])
def test_a_turbo_model_takes_the_checkpoint_it_reads_and_not_its_ckpt_twin(hunyuan21, monkeypatch, variant):
    # each turbo folder holds its weights twice, .ckpt and .safetensors; built with use_safetensors (and
    # enable_flashvdm's VAE with it), the engine reads only config.yaml and model.fp16.safetensors
    monkeypatch.setitem(sys.modules, "hy3dgen", types.ModuleType("hy3dgen"))
    monkeypatch.setitem(sys.modules, "hy3dgen.rembg", types.SimpleNamespace(BackgroundRemover=lambda: None))
    monkeypatch.setitem(sys.modules, "hy3dgen.shapegen", types.SimpleNamespace(Hunyuan3DDiTFlowMatchingPipeline=None))
    runner.hunyuan(args(variant=variant, prefetch=True), Clock())
    repo, sub, vae_repo, vae = runner.HUNYUAN[variant]
    asked = {(r, tuple(o["allow_patterns"])) for r, o in hunyuan21["downloads"]}
    assert asked == {(repo, (f"{sub}/config.yaml", f"{sub}/model.fp16.safetensors")), (vae_repo, (f"{vae}/config.yaml", f"{vae}/model.fp16.safetensors"))}
    for r, folder in ((repo, sub), (vae_repo, vae)):
        assert {f"{folder}/config.yaml", f"{folder}/model.fp16.safetensors"} <= runner.PINS[r][1].keys(), "and it is pinned"


class Numbers(np.ndarray):
    """Enough of a tensor for what the adapter asks of one."""

    def float(self):
        return self

    def cpu(self):
        return self

    def numpy(self):
        return np.asarray(self)


def test_only_points_on_the_thing_are_kept(monkeypatch):
    for name in ("mapanything", "mapanything.utils"):
        monkeypatch.setitem(sys.modules, name, types.ModuleType(name))
    jumps = np.zeros((12, 12), bool)
    jumps[5, 5] = True  # the spout in front of the belly
    monkeypatch.setitem(sys.modules, "mapanything.utils.geometry", types.SimpleNamespace(depth_edge=lambda depth, rtol: jumps))
    rows, columns = np.mgrid[:12, :12]
    view = {"pts3d": np.stack([rows, columns, rows], -1)[None], "depth_along_ray": np.ones((1, 12, 12, 1)), "cam_trans": np.array([[6, 6, 60]])}
    thing = np.zeros((12, 12), bool)
    thing[2:11, 2:11] = True
    points, outside = runner.points_of({k: v.view(Numbers) for k, v in view.items()}, thing)
    assert np.allclose(points + outside, [6, 6, 60]), "the way to the camera, which saw the outside"
    kept = {(int(r), int(c)) for r, c, _ in points}
    assert (6, 6) in kept
    assert not kept & {(0, 0), (2, 2), (3, 3)}, "the room and the rim, where a pixel is half of what is behind"
    assert (5, 5) not in kept, "where the depth jumps"
    unseen = {**view, "mask": np.zeros((1, 12, 12, 1))}
    assert len(runner.points_of({k: v.view(Numbers) for k, v in unseen.items()}, thing)[0]) == 0


def turned(degrees, axis):
    """A camera's turn as the models give it: a quaternion, x y z w."""
    from scipy.spatial.transform import Rotation
    return Rotation.from_euler(axis, degrees, degrees=True)


def test_what_a_level_camera_saw_stands_up_and_faces_the_front_of_the_glb():
    # as the camera sees it, OpenCV's way: y down, z away from the camera
    top, near, far, right = runner.standing(np.array([[0.0, -1.0, 3.0], [0.0, 0.0, 2.0], [0.0, 0.0, 4.0], [1.0, 0.0, 3.0]]), [(0, 0, 0, 1)])
    assert top[1] > 0, "the top of the photo is up, a GLB's +y"
    assert near[2] > far[2], "the side the camera saw faces +z, where a GLB's front is"
    assert right[0] > 0, "and stays on the right: a turn, not a mirror, so no surface turns inside out"


def test_a_thing_photographed_from_above_and_all_round_does_not_lean():
    # four cameras round a thing, each looking 30 degrees down, measured from the third of them, as Pi3 does
    down = [turned(90 * i, "y") * turned(-30, "x") for i in range(4)]
    cameras = [down[2].inv() * c for c in down]
    up, front = down[2].inv().apply([[0, -1, 0], [0, 0, -1]])  # of the table, and towards the first camera
    stands = runner.standing(np.array([up, front]), [c.as_quat() for c in cameras])
    assert np.allclose(stands, [[0, 1, 0], [0, 0, 1]])


def test_a_photo_from_straight_above_has_its_foot_to_the_front():
    foot, nearest = runner.standing(np.array([[0.0, 1.0, 5.0], [0.0, 0.0, 4.0]]), [turned(-90, "x").as_quat(), (0, 0, 0, 1), (0, 0, 0, 1), (0, 0, 0, 1)])
    assert np.isfinite([foot, nearest]).all()


def test_the_encoder_comes_from_the_pinned_code_and_not_from_the_network(monkeypatch):
    torch = types.SimpleNamespace(hub=types.SimpleNamespace(load=lambda *_, **__: pytest.fail("asked GitHub for dinov2")))
    backbones = types.SimpleNamespace(dinov2_vitl14_reg=lambda pretrained: ("large", pretrained))
    monkeypatch.setitem(sys.modules, "torch", torch)
    for name in ("mapanything", "mapanything.models", "mapanything.models.external", "mapanything.models.external.dinov2"):
        monkeypatch.setitem(sys.modules, name, types.ModuleType(name))
    monkeypatch.setitem(sys.modules, "mapanything.models.external.dinov2.hub", types.SimpleNamespace(backbones=backbones))
    runner.encoder_from_the_repo()
    assert torch.hub.load("facebookresearch/dinov2", "dinov2_vitl14_reg", force_reload=False) == ("large", False)


def test_the_photo_models_get_every_photo_upright_and_as_png(tmp_path):
    lying = Image.new("RGB", (40, 20))
    exif = lying.getexif()
    exif[0x0112] = 6  # the phone was held upright
    lying.save(tmp_path / "a.jpg", exif=exif)
    Image.new("RGB", (30, 30)).save(tmp_path / "b.webp")  # MapAnything passes over these
    made = runner.upright_pngs([tmp_path / "a.jpg", tmp_path / "b.webp"], tmp_path)
    assert [Image.open(p).format for p in made] == ["PNG", "PNG"]
    assert [Image.open(p).size for p in made] == [(20, 40), (30, 30)]


@pytest.mark.parametrize("variant, weights", [("", "facebook/map-anything-apache"), ("pi3", "yyfz233/Pi3"), ("vggt", "facebook/VGGT-1B")])
def test_each_photo_model_fetches_its_own_weights(variant, weights, monkeypatch):
    got = []
    monkeypatch.setitem(sys.modules, "numpy", np)
    monkeypatch.setitem(sys.modules, "open3d", types.SimpleNamespace())
    monkeypatch.setitem(sys.modules, "trimesh", types.SimpleNamespace())
    monkeypatch.setitem(sys.modules, "rembg", types.SimpleNamespace(new_session=got.append))
    monkeypatch.setattr(runner, "fetch", lambda repo, *_, **__: got.append(repo))
    monkeypatch.setattr(sys, "path", list(sys.path))
    runner.photos(args(variant=variant, prefetch=True), Clock())
    assert got == [weights, runner.CUTTER], "its weights, and what takes the room away around the thing"


def test_a_hub_model_takes_its_config_and_safetensors_and_none_of_its_other_copies(monkeypatch):
    # PyTorchModelHubMixin (VGGT) reads config.json and model.safetensors, and pytorch_model.bin only
    # where there is no model.safetensors: VGGT-1B's model.pt (5 GB) was downloaded for nothing
    got = []
    monkeypatch.setattr(runner, "fetch", lambda repo, patterns=None, **_: got.append((repo, patterns)))
    for name in ("numpy", "open3d", "trimesh", "torch"):
        monkeypatch.setitem(sys.modules, name, np if name == "numpy" else types.SimpleNamespace())
    monkeypatch.setitem(sys.modules, "rembg", types.SimpleNamespace(new_session=lambda *_: None))
    monkeypatch.setitem(sys.modules, "huggingface_hub", types.SimpleNamespace(snapshot_download=lambda *_, **__: None))
    monkeypatch.setattr(sys, "path", list(sys.path))
    runner.photos(args(variant="vggt", prefetch=True), Clock())
    assert got == [("facebook/VGGT-1B", runner.MIXIN)]
    assert runner.MIXIN == ["config.json", "model.safetensors"]
    assert set(runner.PINS["facebook/VGGT-1B"][1]) == set(runner.MIXIN), "what it takes is what is pinned"


@pytest.mark.parametrize("engine, weights", [("triposg", "VAST-AI/TripoSG"), ("partcrafter", "wgsxm/PartCrafter"), ("flexpart", "gucci233/FlexPart"), ("step1x", "stepfun-ai/Step1X-3D")])
def test_an_engine_of_one_photo_fetches_its_weights_and_the_free_cutter(engine, weights, tmp_path, monkeypatch):
    # TripoSG's and PartCrafter's own cutter, RMBG-1.4, is not for commercial use: it is neither fetched nor run
    got, sessions = [], []
    monkeypatch.setattr(runner, "fetch", lambda repo, patterns=None, **_: got.append(repo) or str(tmp_path))
    for name in ("numpy", "trimesh", "torch"):
        monkeypatch.setitem(sys.modules, name, np if name == "numpy" else types.SimpleNamespace())
    monkeypatch.setitem(sys.modules, "rembg", types.SimpleNamespace(new_session=sessions.append))
    monkeypatch.setitem(sys.modules, "huggingface_hub", types.SimpleNamespace(snapshot_download=lambda *_, **__: None))
    monkeypatch.setattr(sys, "path", list(sys.path))
    (tmp_path / "configs").mkdir()
    (tmp_path / "configs" / "flexpart_inference.json").write_text("{}")
    getattr(runner, engine)(args(prefetch=True, repo=str(tmp_path)), Clock())
    assert got[0] == weights and not any("RMBG" in repo for repo in got)
    assert sessions == [runner.CUTTER]


def test_a_photo_the_main_cut_failed_on_is_cut_by_the_small_one(tmp_path, monkeypatch):
    done = []
    monkeypatch.setitem(sys.modules, "rembg", types.SimpleNamespace(new_session=lambda name: name, remove=lambda image, session: done.append((image.mode, session)) or picture((20, 30, 60, 50))))
    already, whole = str(tmp_path / "cut.png"), str(tmp_path / "photo.png")
    picture((20, 30, 60, 50)).save(already)
    picture((20, 30, 60, 50)).convert("RGB").save(whole)
    assert runner.cut_out(already).getchannel("A").getbbox() == (30, 20, 50, 60) and not done, "cut before: taken as it is"
    assert runner.cut_out(whole).getchannel("A").getbbox() == (30, 20, 50, 60)
    assert done == [("RGB", runner.CUTTER)]


@pytest.fixture
def crafter(tmp_path, monkeypatch):
    """PartCrafter's code, torch and the hub as stand-ins that remember how they were called."""
    import contextlib
    calls = {}
    part = lambda area, faces=10: types.SimpleNamespace(area=area, faces=[0] * faces)

    class Pipeline:
        model_cpu_offload_seq = None
        vae = types.SimpleNamespace(_decode=lambda **_: None)

        @classmethod
        def from_pretrained(cls, weights, **options):
            calls["load"] = (weights, options)
            return cls()

        def to(self, device=None, dtype=None):
            calls["to" if device else "all_in"] = device or dtype
            return self

        def __call__(self, **options):  # as the real one: what a part's surface fails with is swallowed, and None comes
            calls["run"] = options
            meshes = []
            for made in calls.get("surfaces", [part(1.0), None, part(5.0)]):
                try:
                    meshes.append(calls["code"].hierarchical_extract_geometry(made))
                except Exception:
                    meshes.append(None)
            return types.SimpleNamespace(meshes=meshes)

    def surface(made):
        if isinstance(made, Exception):
            raise made
        return made

    torch = types.SimpleNamespace(float16="half", float32="full", zeros=lambda *_, **__: None, no_grad=contextlib.nullcontext,
                                  Generator=lambda: types.SimpleNamespace(manual_seed=lambda seed: seed),
                                  cuda=types.SimpleNamespace(empty_cache=lambda: None))
    modules = {
        "torch": torch, "trimesh": types.SimpleNamespace(),
        "huggingface_hub": types.SimpleNamespace(snapshot_download=lambda repo, **_: f"hub/{repo}"),
        "src.pipelines.pipeline_partcrafter": calls.setdefault("code", types.SimpleNamespace(PartCrafterPipeline=Pipeline, hierarchical_extract_geometry=surface)),
    }
    for name in ("src", "src.pipelines"):
        monkeypatch.setitem(sys.modules, name, types.ModuleType(name))
    for name, module in modules.items():
        monkeypatch.setitem(sys.modules, name, module)
    monkeypatch.delitem(sys.modules, "torch_cluster", raising=False)
    monkeypatch.setattr(runner, "cut_out", lambda path: picture((20, 30, 60, 50)))
    monkeypatch.setitem(sys.modules, "rembg", types.SimpleNamespace(new_session=lambda name: name))
    monkeypatch.setattr(runner, "part_scene", lambda parts: types.SimpleNamespace(export=lambda path: calls.update(parts=parts, exported=path)))
    monkeypatch.setattr(runner, "fetch", lambda repo, patterns=None, **_: calls.setdefault("fetched", []).append((repo, patterns)))
    monkeypatch.setattr(sys, "path", list(sys.path))
    return calls


def test_partcrafter_makes_the_parts_asked_for_from_one_picture(crafter):
    runner.partcrafter(args(parts=6, repo="pack/repo"), Clock())
    assert crafter["load"] == ("hub/wgsxm/PartCrafter", {"torch_dtype": "half"})
    assert crafter["all_in"] == "half", "tables the weights do not hold are made in full: a full one met a half layer in every part"
    pictures = crafter["run"]["image"]
    assert len(pictures) == 6 and all(p is pictures[0] for p in pictures), "the same picture once for each part"
    assert pictures[0].size == (48, 48) and pictures[0].getpixel((0, 0)) == (255, 255, 255), "the subject on a white square with room around it"
    assert crafter["run"]["attention_kwargs"] == {"num_parts": 6}
    assert [p.area for p, _ in crafter["parts"]] == [5.0, 1.0], "a part that did not decode is left out"
    assert crafter["exported"] == "out.glb"
    assert "pack/repo" in sys.path, "its weights name its classes as src.…"
    assert sys.modules["torch_cluster"].fps is None, "training's sampler, never called in a run, is not needed"


def test_a_part_the_card_had_no_memory_for_stops_the_run_and_is_not_just_missing(crafter):
    # the program goes a step down its memory ladder at these words; PartCrafter keeps them to itself
    part = types.SimpleNamespace(area=1.0, faces=[0] * 10)
    crafter["surfaces"] = [part, RuntimeError("CUDA out of memory. Tried to allocate 2.00 GiB")]
    with pytest.raises(RuntimeError, match="CUDA out of memory"):
        runner.partcrafter(args(parts=2), Clock())


def test_when_no_part_has_a_surface_the_run_says_why(crafter):
    crafter["surfaces"] = [RuntimeError("mat1 and mat2 must have the same dtype")] * 2
    with pytest.raises(RuntimeError, match="same dtype"):
        runner.partcrafter(args(parts=2), Clock())


def test_a_part_with_no_surface_leaves_the_others_and_is_said(crafter, capsys):
    part = types.SimpleNamespace(area=1.0, faces=[0] * 10)
    crafter["surfaces"] = [part, ValueError("expanded_coords is too large")]
    runner.partcrafter(args(parts=2), Clock())
    assert len(crafter["parts"]) == 1
    assert "expanded_coords is too large" in capsys.readouterr().out


def test_partcrafter_on_the_processor_runs_in_full_precision_there(crafter):
    runner.partcrafter(args(parts=2, device="cpu"), Clock())
    assert crafter["load"][1] == {"torch_dtype": "full"}


def test_partcrafter_takes_its_whole_repository_and_the_small_background_cutter(crafter):
    runner.partcrafter(args(prefetch=True), Clock())
    assert crafter["fetched"] == [("wgsxm/PartCrafter", None)]
    assert "run" not in crafter


@pytest.fixture
def pointer(crafter, tmp_path, monkeypatch):
    """FlexPart's code, beside which the run is PartCrafter's: its pipeline is put together from two repositories."""
    class Pipeline(crafter["code"].PartCrafterPipeline):
        def __init__(self, **pieces):
            crafter["pieces"] = pieces

        def enable_sequential_cpu_offload(self, device):
            crafter["offload"] = "sequential"

    piece = lambda: types.SimpleNamespace(from_pretrained=lambda where, **how: (where, how))
    code = crafter["code"] = types.SimpleNamespace(
        FlexPartPipeline=Pipeline, FlexPartDiTModel=piece(), TripoSGVAEModel=piece(), Dinov2Model=piece(), BitImageProcessor=piece(),
        hierarchical_extract_geometry=crafter["code"].hierarchical_extract_geometry)
    monkeypatch.setitem(sys.modules, "src.pipelines.pipeline_flexpart", code)
    monkeypatch.setitem(sys.modules, "src.schedulers", types.SimpleNamespace(RectifiedFlowScheduler=piece()))
    monkeypatch.delitem(sys.modules, "kiui.mesh_utils", raising=False)
    crafter["image"] = str(tmp_path / "cut.png")
    picture((20, 30, 60, 50)).save(crafter["image"])
    return crafter


def test_flexpart_makes_a_part_for_each_place_pointed_at(pointer):
    runner.flexpart(args(image=pointer["image"], points=[(0.4, 0.4), (0.3, 0.2)]), Clock())
    run = pointer["run"]
    assert run["attention_kwargs"] == {"num_parts": 2} and len(run["image"]) == 2
    assert run["image"][0].size == (48, 48), "the subject, 20 by 40, on a square with a tenth of it to spare on each side"
    assert run["image"][0].getpixel((0, 0)) == (255, 255, 255) and run["image"][0].getpixel((24, 24)) == (200, 100, 50)
    assert run["points_prompt"] == [pytest.approx((0.5, 0.5)), pytest.approx((14 / 48, 4 / 48))], "the places move with the subject"


def test_flexpart_takes_what_it_shares_from_triposg_and_all_in_one_precision(pointer):
    runner.flexpart(args(image=pointer["image"], points=[(0.4, 0.4)]), Clock())
    pieces = pointer["pieces"]
    assert pieces["transformer"] == ("hub/gucci233/FlexPart", {"torch_dtype": "half"})
    assert pieces["vae"] == ("hub/VAST-AI/TripoSG", {"subfolder": "vae", "torch_dtype": "half"})
    assert pointer["all_in"] == "half"


def test_a_part_pointed_at_has_the_colour_of_its_dot_even_when_another_is_missing(pointer):
    # the page draws the dots in PART_COLOURS, in the order they were put
    part = lambda area: types.SimpleNamespace(area=area, faces=[0] * 10)
    pointer["surfaces"] = [part(1.0), ValueError("no surface"), part(5.0)]
    runner.flexpart(args(image=pointer["image"], points=[(0.4, 0.4)] * 3), Clock())
    assert [(m.area, c) for m, c in pointer["parts"]] == [(1.0, runner.PART_COLOURS[0]), (5.0, runner.PART_COLOURS[2])]


def test_flexpart_downloads_only_what_it_uses_of_triposg(pointer, tmp_path, monkeypatch):
    # its transformer's settings are in its code, not beside its weights, where diffusers looks for them
    settings = tmp_path / "repo" / "configs" / "flexpart_inference.json"
    settings.parent.mkdir(parents=True)
    settings.write_text('{"width": 2048}')
    (tmp_path / "hub").mkdir()
    monkeypatch.setattr(runner, "fetch", lambda repo, patterns=None, **_: pointer.setdefault("fetched", []).append((repo, patterns)) or str(tmp_path / "hub"))
    runner.flexpart(args(prefetch=True, repo=str(tmp_path / "repo")), Clock())
    (own, everything), (base, pieces) = pointer["fetched"]
    assert (own, everything, base) == ("gucci233/FlexPart", None, "VAST-AI/TripoSG")
    assert "vae/*" in pieces and not any(p.startswith("transformer") for p in pieces)
    assert (tmp_path / "hub" / "config.json").read_text() == '{"width": 2048}'


def test_flexpart_keeps_on_the_card_what_it_reads_past_the_layers(pointer):
    # layer by layer, a table's numbers come to the card when it is called, and these it reads without a call
    weight = types.SimpleNamespace(to=lambda device: f"on {device}")
    weight.detach = lambda: weight
    net = types.SimpleNamespace(null_box_prompt_emb=types.SimpleNamespace(weight=weight), blocks="layers")
    net.named_children = lambda: [(n, v) for n, v in vars(net).items() if n != "named_children"]
    pointer["code"].FlexPartDiTModel = types.SimpleNamespace(from_pretrained=lambda *_, **__: net)
    runner.flexpart(args(image=pointer["image"], points=[(0.4, 0.4)]), Clock())
    assert net.null_box_prompt_emb.weight is weight
    runner.flexpart(args(image=pointer["image"], points=[(0.4, 0.4)], offload="sequential"), Clock())
    assert net.null_box_prompt_emb.weight == "on cuda" and net.blocks == "layers"


def test_places_are_read_as_shares_of_the_picture():
    assert runner.places("0.25,0.5;1,0") == [(0.25, 0.5), (1.0, 0.0)]
    for wrong in ("", "0.5", "0.5,1.2", "nan,0.5", "a,b", ";".join(["0.5,0.5"] * 17)):
        with pytest.raises(ValueError):
            runner.places(wrong)


@pytest.mark.parametrize("name, value", [
    ("a ball", lambda p: 0.7 - (p ** 2).sum(-1) ** 0.5),
    ("a wall thinner than a step", lambda p: 0.012 - abs(p[:, 0] - 0.301))])
def test_only_what_lies_by_the_surface_is_asked_finely_and_the_surface_is_the_same(name, value):
    torch = pytest.importorskip("torch")
    asked = []

    def ask(points):
        asked.append(len(points))
        return value(points)
    got = runner.near_surface(torch, ask, 96, 1.05)
    line = torch.arange(97) * (2.1 / 96) - 1.05
    want = value(torch.cartesian_prod(line, line, line)).reshape(97, 97, 97)
    wrong = (got > 0) != (want > 0)
    assert not wrong.any(), f"{name}: {int(wrong.sum())} points on the wrong side"
    assert sum(asked) < 97 ** 3 / 3, "asking everywhere is what this is there to spare"


def test_step1x_never_runs_the_file_under_tencents_license_nor_what_only_training_needs(tmp_path, monkeypatch):
    code = tmp_path / "step1x3d_geometry"
    for name, text in {"__init__": "from pytorch_lightning.utilities.rank_zero import rank_zero_debug, rank_zero_info, rank_zero_only\nfrom . import data, models, systems",
                       "data": "raise ImportError('training')", "systems": "raise ImportError('training')", "models/__init__": "from . import autoencoders, conditional_encoders",
                       "models/conditional_encoders/__init__": "from . import t5_encoder", "models/conditional_encoders/t5_encoder": "raise ImportError('bs4')",
                       "models/conditional_encoders/dinov2_with_registers/__init__": "",
                       "models/conditional_encoders/dinov2_with_registers/modeling_dinov2_with_registers": "class Dinov2WithRegistersPreTrainedModel: pass",
                       "models/autoencoders/__init__": "from .volume_decoders import HierarchicalVolumeDecoder, VanillaVolumeDecoder",
                       "models/autoencoders/volume_decoders": "raise ImportError('non-commercial')",
                       "models/pipelines/__init__": "", "models/pipelines/pipeline": "class Step1X3DGeometryPipeline: pass"}.items():
        (code / name).parent.mkdir(parents=True, exist_ok=True)
        (code / f"{name}.py").write_text(text)
    monkeypatch.syspath_prepend(tmp_path)
    before = set(sys.modules)
    try:
        pipeline = runner.step1x_code()
    finally:
        for name in set(sys.modules) - before:
            del sys.modules[name]
    assert {"vae", "visual_encoder"} == set(pipeline._exclude_from_cpu_offload), "both are asked past the hooks that would bring them to the card"


def test_step1x_takes_only_the_shapes_weights(monkeypatch):
    got = []
    monkeypatch.setattr(runner, "fetch", lambda repo, patterns=None, **_: got.append((repo, patterns)))
    monkeypatch.setattr(sys, "path", list(sys.path))
    monkeypatch.setattr(runner, "fetch_cutter", lambda: None)
    runner.step1x(args(prefetch=True), Clock())
    assert got == [("stepfun-ai/Step1X-3D", ["Step1X-3D-Geometry-1300m/*"]), ("facebook/dinov2-with-registers-large", ["*.json"])]
    assert all(name.startswith("Step1X-3D-Geometry-1300m/") for name in runner.PINS[got[0][0]][1])


@pytest.mark.parametrize("device, precision", [("cuda", "half"), ("cpu", "full")])
def test_triposg_runs_in_one_precision_whatever_its_weights_leave_out(tmp_path, monkeypatch, device, precision):
    # from 0.3.3 to 0.3.6 it was loaded in half by torch_dtype alone: its decoder's table of frequencies is not in
    # the weights, stayed in full, and TripoSG stopped on every graphics card (reports: RuntimeError again and again)
    import contextlib
    calls = {}

    class Pipeline:
        vae = types.SimpleNamespace(_decode=lambda **_: None)

        @classmethod
        def from_pretrained(cls, weights, **options):
            calls["load"] = (weights, options)
            return cls()

        def to(self, device=None, dtype=None):
            calls["to" if device else "all_in"] = device or dtype
            return self

        def __call__(self, **options):
            calls["run"] = options
            return types.SimpleNamespace(samples=[(np.zeros((3, 3)), np.array([[0, 1, 2]]))])

    torch = types.SimpleNamespace(float16="half", float32="full", zeros=lambda *_, **__: None, no_grad=contextlib.nullcontext,
                                  Generator=lambda: types.SimpleNamespace(manual_seed=lambda seed: seed), cuda=types.SimpleNamespace(empty_cache=lambda: None))
    for name, module in {
        "torch": torch, "trimesh": types.SimpleNamespace(Trimesh=lambda *_: types.SimpleNamespace(export=lambda path: calls.update(exported=path))),
        "huggingface_hub": types.SimpleNamespace(snapshot_download=lambda repo, **_: f"hub/{repo}"),
        "triposg": types.ModuleType("triposg"), "triposg.pipelines": types.ModuleType("triposg.pipelines"),
        "triposg.pipelines.pipeline_triposg": types.SimpleNamespace(TripoSGPipeline=Pipeline),
    }.items():
        monkeypatch.setitem(sys.modules, name, module)
    monkeypatch.setattr(sys, "path", list(sys.path))
    monkeypatch.setattr(runner, "cut_out", lambda path: picture((20, 30, 60, 50)))
    runner.triposg(args(device=device), Clock())
    assert calls["load"] == ("hub/VAST-AI/TripoSG", {"torch_dtype": precision})
    assert calls["all_in"] == precision
    assert calls["run"]["image"].size == (48, 48) and calls["run"]["use_flash_decoder"] is False, "the flash decoder is Tencent's code"
    assert calls["exported"] == "out.glb"


def test_parts_come_biggest_first_each_in_the_colour_a_slicer_gives_it():
    part = lambda area, faces=10: types.SimpleNamespace(area=area, faces=[0] * faces)
    small, big, empty = part(1.0), part(5.0), part(9.0, faces=0)
    got = runner.coloured_parts([small, None, big, empty])
    assert [m for m, _ in got] == [big, small], "the biggest is the base, an empty or undecoded one goes"
    assert [c for _, c in got] == ["#F2F2F2", "#1F1F1F"], "mesh-kit's PART_COLOURS: white base, black second"
    with pytest.raises(RuntimeError, match="none of its parts"):
        runner.coloured_parts([None, empty])


def test_a_part_colour_goes_into_the_glb_as_glTF_wants_it_linear():
    assert runner.linear("#FFFFFF") == [1.0, 1.0, 1.0]
    assert runner.linear("#000000") == [0.0, 0.0, 0.0]
    assert runner.linear("#808080")[0] == pytest.approx(0.2159, abs=1e-4), "sRGB 50 % grey is about a fifth of the light"


def pinned(tmp_path, monkeypatch, served):
    """A repository pinned at one commit, and a hub that serves `served` over the right files: what it was asked
    for is returned."""
    import hashlib
    weights, config = b"weights", b"model: hy3dgen.shapegen.models.Model\n"
    blob = hashlib.sha1(b"blob %d\0" % len(config) + config).hexdigest()
    monkeypatch.setattr(runner, "PINS", {"me/model": ("c0ffee", {
        "dit/model.bin": f"sha256:{hashlib.sha256(weights).hexdigest()}",
        "dit/config.yaml": f"git:{blob}",
        "other/never.bin": "sha256:" + "0" * 64,
    })})
    asked = []

    def snapshot_download(repo, revision, allow_patterns=None, **options):
        asked.append((repo, revision, allow_patterns))
        where = Path(options.get("local_dir") or tmp_path / "snapshots" / revision)
        for name, data in {"dit/model.bin": weights, "dit/config.yaml": config, **served}.items():
            (where / name).parent.mkdir(parents=True, exist_ok=True)
            (where / name).write_bytes(data)
        return str(where)

    monkeypatch.setitem(sys.modules, "huggingface_hub", types.SimpleNamespace(snapshot_download=snapshot_download))
    monkeypatch.setenv("HF_HOME", str(tmp_path / "hf"))
    return asked


def test_a_model_comes_at_its_pinned_commit_and_main_is_that_commit_for_the_offline_runs(tmp_path, monkeypatch):
    asked = pinned(tmp_path, monkeypatch, {})
    where = Path(runner.fetch("me/model", ["dit/*"]))
    assert asked == [("me/model", "c0ffee", ["dit/*"])], "never main, which its owner can change"
    assert (where / "dit/model.bin").read_bytes() == b"weights"
    assert (tmp_path / "hf/hub/models--me--model/refs/main").read_text() == "c0ffee"
    # into a folder of its own it is checked the same
    runner.fetch("me/model", ["dit/*"], local_dir=tmp_path / "here")
    assert (tmp_path / "here/dit/config.yaml").is_file()


@pytest.mark.parametrize("served", [{"dit/model.bin": b"other weights"}, {"dit/config.yaml": b"model: os.system\n"}])
def test_a_file_that_is_not_the_one_pinned_is_deleted_and_the_install_stops(tmp_path, monkeypatch, served):
    pinned(tmp_path, monkeypatch, served)
    with pytest.raises(SystemExit, match="is not the file pinned"):
        runner.fetch("me/model", ["dit/*"])
    assert not (tmp_path / "snapshots/c0ffee" / next(iter(served))).exists(), "no engine can read it"
    assert not (tmp_path / "hf/hub/models--me--model/refs/main").exists()


def test_a_pinned_file_that_did_not_come_stops_the_install(tmp_path, monkeypatch):
    pinned(tmp_path, monkeypatch, {})
    with pytest.raises(SystemExit, match="other/never.bin"):
        runner.fetch("me/model")


def test_every_repository_an_engine_takes_is_pinned_to_a_commit_with_each_file_hashed():
    import re
    source = Path(runner.__file__).read_text(encoding="utf-8")
    taken = set(re.findall(r'fetch\("([^"]+)"', source)) | {r for r, _, v, _ in runner.HUNYUAN.values()} | {v for _, _, v, _ in runner.HUNYUAN.values() if v} | {r for r, *_ in runner.PHOTOS.values()}
    assert taken <= runner.PINS.keys(), taken - runner.PINS.keys()
    for repo, (sha, files) in runner.PINS.items():
        assert re.fullmatch(r"[0-9a-f]{40}", sha), repo
        assert files and all(re.fullmatch(r"sha256:[0-9a-f]{64}|git:[0-9a-f]{40}", h) for h in files.values()), repo


def test_the_cut_writes_what_it_found_beside_the_picture(tmp_path, monkeypatch):
    source = tmp_path / "in.png"
    picture((30, 30, 70, 70)).convert("RGB").save(source)
    keep = lambda image, session: picture((30, 30, 70, 70))
    monkeypatch.setitem(sys.modules, "rembg", types.SimpleNamespace(new_session=lambda name: name, remove=keep))
    out = tmp_path / "cut-input.png"
    runner.cut(args(image=str(source), out=str(out)), Clock())
    assert out.exists()
    assert json.loads(out.with_suffix(".json").read_text())["pieces"] == 1


def test_a_photo_taken_sideways_is_turned_before_the_cut(tmp_path, monkeypatch):
    wide = Image.new("RGB", (40, 20), "red")
    exif = Image.Exif()
    exif[0x0112] = 6  # the phone was held upright
    source = tmp_path / "in.jpg"
    wide.save(source, exif=exif)
    seen = {}
    def cut_out(image, session):
        seen["size"] = image.size
        return picture((30, 30, 70, 70))
    monkeypatch.setitem(sys.modules, "rembg", types.SimpleNamespace(new_session=lambda name: name, remove=cut_out))
    runner.cut(args(image=str(source), out=str(tmp_path / "cut.png")), Clock())
    assert seen["size"] == (20, 40)


class FakeTorch:
    """Just enough torch for lean(): load, the default dtype, and parameters that can be looked at."""

    float16, float32 = "half", "full"

    def __init__(self, unmappable=False):
        self.loads, self.dtype, self.unmappable = [], "full", unmappable
        self.load = self._load

    def _load(self, f, *args, **kw):
        if kw.get("mmap") and self.unmappable:
            raise RuntimeError("mmap can only be used with files saved with torch.save(_use_new_zipfile_serialization=True)")
        self.loads.append(kw.get("mmap", False))
        return {"model": {}}

    def get_default_dtype(self):
        return self.dtype

    def set_default_dtype(self, d):
        self.dtype = d

    def isfinite(self, t):
        return types.SimpleNamespace(all=lambda: types.SimpleNamespace(item=lambda: t != "inf"))


def test_lean_maps_the_weights_from_the_disk_and_builds_in_half_then_puts_all_back(tmp_path):
    torch, built = FakeTorch(), []
    load = torch.load
    def build():
        built.append(torch.get_default_dtype())
        torch.load(str(tmp_path / "w.ckpt"), map_location="cpu", weights_only=True)
        return "pipe"
    assert runner.lean(torch, build, half=True) == ("pipe", "fp16")
    assert built == ["half"] and torch.loads == [True], "mapped, and built in half precision"
    assert torch.get_default_dtype() == "full" and torch.load == load, "torch is as it was after"


def test_lean_keeps_full_precision_where_the_model_runs_in_it(tmp_path):
    torch, built = FakeTorch(), []
    runner.lean(torch, lambda: built.append(torch.get_default_dtype()) or torch.load(str(tmp_path / "w")), half=False)
    assert built == ["full"] and torch.loads == [True]


def test_a_checkpoint_that_cannot_be_mapped_is_read_as_before(tmp_path):
    torch = FakeTorch(unmappable=True)
    assert runner.lean(torch, lambda: torch.load(str(tmp_path / "old.pt")), half=False) == ({"model": {}}, "fp32")
    assert torch.loads == [False]


def test_a_build_that_fails_in_half_precision_is_made_again_in_full(tmp_path):
    torch, built = FakeTorch(), []
    def build():
        built.append(torch.get_default_dtype())
        if torch.get_default_dtype() == "half":
            raise RuntimeError('"erfinv_vml_cpu" not implemented for \'Half\'')
        return "pipe"
    assert runner.lean(torch, build, half=True) == ("pipe", "fp32")
    assert built == ["half", "full"] and torch.get_default_dtype() == "full"


def test_a_half_build_with_a_value_out_of_range_is_made_again_in_full(tmp_path):
    torch, built = FakeTorch(), []
    def build():
        built.append(torch.get_default_dtype())
        value = "inf" if torch.get_default_dtype() == "half" else "1.0"
        return types.SimpleNamespace(model=types.SimpleNamespace(parameters=lambda: [value], buffers=lambda: []))
    pipe, how = runner.lean(torch, build, half=True, parts=lambda p: [p.model])
    assert how == "fp32" and built == ["half", "full"]


def test_an_engine_whose_program_has_gone_stops_too():
    parents, ended = iter([100, 100, 100, 1]), []
    runner.stop_with_parent(getppid=lambda: next(parents), wait=lambda s: None, end=ended.append)
    assert ended == [1], "its parent changed: the program that started it is gone"


def test_rembg_gets_its_pymatting_without_numba_whose_files_windows_may_refuse():
    # rembg imports these for an alpha matting no engine here asks for (Smart App Control letter, 2026-11-27)
    from pymatting.alpha.estimate_alpha_cf import estimate_alpha_cf
    from pymatting.foreground.estimate_foreground_ml import estimate_foreground_ml
    from pymatting.util.util import stack_images

    assert "numba" not in sys.modules
    with pytest.raises(RuntimeError, match="alpha matting"):
        stack_images(estimate_alpha_cf, estimate_foreground_ml)
