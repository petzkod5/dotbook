"""The portable project schema. All physical sizes are inches except PDF styles (points)."""

from typing import Annotated, Literal, Self
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, model_validator

MAX_PAGES = 100
MAX_MARKERS = 128
MAX_BOOK = 500 * 1024**2
# A subject spans at least 5% of each dimension. The margin absorbs float rounding.
MIN_SUBJECT_SPAN = 0.04999
Hex = Annotated[str, Field(pattern=r"^#[a-fA-F0-9]{6}$")]
Id = Annotated[str, Field(pattern=r"^[a-f0-9]{32}$")]
Unit = Annotated[float, Field(ge=0, le=1)]
Title = Annotated[str, Field(min_length=1, max_length=100, pattern=r"^[^\x00-\x1f]+$")]
Shape = Literal["circle", "staggered", "square", "hexagon"]
Paper = Literal["Letter", "A4", "A5", "8 × 8", "Custom"]
Side = Literal["left", "right", "top", "bottom"]
Sides = Literal["single", "double", "blanks"]


def new_id() -> str:
    return uuid4().hex


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, allow_inf_nan=False)


class Marker(Model):
    code: str = Field(min_length=1, max_length=16, pattern=r"^[\w][\w ./-]*$")
    name: str = Field(default="", max_length=48, pattern=r"^[^\x00-\x1f]*$")
    hex: Hex

    @property
    def rgb(self) -> tuple[int, int, int]:
        r, g, b = bytes.fromhex(self.hex[1:])
        return r, g, b


class Subject(Model):
    left: Unit = 0.05
    top: Unit = 0.05
    right: Unit = 0.95
    bottom: Unit = 0.95

    @model_validator(mode="after")
    def bounds(self) -> Self:
        if (
            self.right - self.left < MIN_SUBJECT_SPAN
            or self.bottom - self.top < MIN_SUBJECT_SPAN
        ):
            raise ValueError("Select at least 5% of each image dimension.")
        if (self.left, self.top, self.right, self.bottom) == (0, 0, 1, 1):
            raise ValueError("Leave some background outside the subject.")
        return self


class Edit(Model):
    physical: bool = False
    diameter_mm: float = Field(default=3.5, ge=2.5, le=8)
    gap_mm: float = Field(default=0.5, ge=0.4, le=4)
    columns: int = Field(default=48, ge=16, le=100)
    size: float = Field(default=0.9, ge=0.5, le=0.96)
    shape: Shape = "circle"
    dither: bool = False
    fit: Literal["fill", "fit"] = "fill"
    zoom: float = Field(default=1, ge=1, le=5)
    x: Unit = 0.5
    y: Unit = 0.5
    brightness: float = Field(default=1, ge=0.25, le=2)
    contrast: float = Field(default=1.08, ge=0.25, le=2)
    saturation: float = Field(default=1.08, ge=0, le=2)
    sharpness: float = Field(default=1.3, ge=0, le=3)
    simplify: Unit = 0
    faces: bool = False
    background: Hex | None = None
    subject: Subject | None = None
    tolerance: int = Field(default=35, ge=0, le=150)


class Page(Model):
    id: Id = Field(default_factory=new_id)
    photo: Id
    name: Title
    edit: Edit = Field(default_factory=Edit)
    legend: bool = True
    # Most palette markers this page may use, not counting paper. 0 means no limit.
    max_markers: int = Field(default=0, ge=0, le=MAX_MARKERS)


class Print(Model):
    paper: Paper = "Letter"
    width: float = Field(default=8.5, ge=5, le=18)
    height: float = Field(default=11, ge=5, le=18)
    landscape: bool = False
    binding: Literal["Wire-O", "Spiral"] = "Wire-O"
    side: Side = "left"
    gutter: float = Field(default=0.75, ge=0.5, le=1.5)
    margin: float = Field(default=0.375, ge=0.25, le=1)
    bleed: float = Field(default=0, ge=0, le=0.25)
    sides: Sides = "single"
    outline: float = Field(default=0.45, ge=0.2, le=1)
    font: float = Field(default=6, ge=4, le=12)
    opacity: float = Field(default=0.55, ge=0.2, le=1)
    answers: Literal[0, 1, 4, 9] = 0
    instructions: bool = False
    reference: bool = False
    dedication: str = Field(default="", max_length=400)
    front_photo: Id | None = None
    back_photo: Id | None = None
    back: str = Field(default="", max_length=240)


class Book(Model):
    version: Literal[1] = 1
    title: Title = "Untitled book"
    pages: list[Page] = Field(default_factory=list, max_length=MAX_PAGES)
    colors: int = Field(default=16, ge=2, le=MAX_MARKERS)
    markers: list[Marker] = Field(default_factory=list, max_length=MAX_MARKERS)
    defaults: Edit = Field(default_factory=Edit)
    print: Print = Field(default_factory=Print)

    @model_validator(mode="after")
    def unique(self) -> Self:
        if len({p.id for p in self.pages}) != len(self.pages):
            raise ValueError("Page IDs must be unique.")
        if len({m.code.casefold() for m in self.markers}) != len(self.markers):
            raise ValueError("Each marker needs a unique code.")
        return self

    @property
    def photos(self) -> set[str]:
        """Page photos plus uploaded cover images, which no page references."""
        covers = {
            photo
            for photo in (self.print.front_photo, self.print.back_photo)
            if photo is not None
        }
        return {p.photo for p in self.pages} | covers
