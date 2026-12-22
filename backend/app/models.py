"""Persisted and API models.

Compatibility notes: partial-update models deliberately widen required create
fields to allow None. SQLModel's Field typing accepts type classes, while its
runtime and SQLAlchemy also accept instantiated types (needed for timezone=True).
The local assignment/call-overload exceptions below preserve validation and DDL;
see docs/WO_FIX_05_REPORT.md for the compatibility checks.
"""

import uuid
from datetime import datetime, timezone
from typing import Any, Optional

from pydantic import EmailStr
from sqlalchemy import Column, DateTime, Index, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlmodel import Field, Relationship, SQLModel


def get_datetime_utc() -> datetime:
    return datetime.now(timezone.utc)


def _jsonb_field() -> Any:
    return Field(default=None, sa_column=Column(JSONB, nullable=True))


class ClientIdCreate(SQLModel):
    """Mixin for *Create schemas that lets the frontend supply the
    primary-key UUID, so client-generated IDs and their cross-references
    round-trip through create endpoints. Falls back to a fresh UUID when the
    client omits it (preserving the previous server-generated behaviour)."""

    id: uuid.UUID = Field(default_factory=uuid.uuid4)


# ============================================================================
# User
# ============================================================================
class UserBase(SQLModel):
    email: EmailStr = Field(unique=True, index=True, max_length=255)
    is_active: bool = True
    is_superuser: bool = False
    full_name: str | None = Field(default=None, max_length=255)


class UserCreate(UserBase):
    password: str = Field(min_length=8, max_length=128)


class UserRegister(SQLModel):
    email: EmailStr = Field(max_length=255)
    password: str = Field(min_length=8, max_length=128)
    full_name: str | None = Field(default=None, max_length=255)


class UserUpdate(UserBase):
    email: EmailStr | None = Field(default=None, max_length=255)  # type: ignore[assignment]
    password: str | None = Field(default=None, min_length=8, max_length=128)


class UserUpdateMe(SQLModel):
    full_name: str | None = Field(default=None, max_length=255)
    email: EmailStr | None = Field(default=None, max_length=255)


class UpdatePassword(SQLModel):
    current_password: str = Field(min_length=8, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class User(UserBase, table=True):
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    hashed_password: str | None = Field(default=None)
    nomad_sub: str | None = Field(default=None, unique=True, index=True)
    nomad_name: str | None = Field(default=None)
    nomad_email: str | None = Field(default=None)
    created_at: datetime | None = Field(  # type: ignore[call-overload]  # SQLModel omits type instances.
        default_factory=get_datetime_utc,
        sa_type=DateTime(timezone=True),
    )
    materials: list["LabMaterial"] = Relationship(
        back_populates="owner", cascade_delete=True
    )
    solutions: list["LabSolution"] = Relationship(
        back_populates="owner", cascade_delete=True
    )
    processes: list["Process"] = Relationship(
        back_populates="owner", cascade_delete=True
    )
    experiments: list["Experiment"] = Relationship(
        back_populates="owner", cascade_delete=True
    )
    results: list["ExperimentResults"] = Relationship(
        back_populates="owner", cascade_delete=True
    )
    analyses: list["Analysis"] = Relationship(
        back_populates="owner", cascade_delete=True
    )
    planes: list["Plane"] = Relationship(back_populates="owner", cascade_delete=True)
    plane_folders: list["PlaneFolder"] = Relationship(
        back_populates="owner", cascade_delete=True
    )
    shared_planes: list["PlaneShare"] = Relationship(cascade_delete=True)


class UserPublic(UserBase):
    id: uuid.UUID
    created_at: datetime | None = None


class UsersPublic(SQLModel):
    data: list[UserPublic]
    count: int


# ============================================================================
# Plane + Canvas elements
# ============================================================================
class PlaneBase(SQLModel):
    name: str = Field(min_length=1, max_length=255)
    folder_id: uuid.UUID | None = None
    position: int = 0


class PlaneCreate(ClientIdCreate, PlaneBase):
    pass


class PlaneUpdate(PlaneBase):
    name: str | None = Field(default=None, min_length=1, max_length=255)  # type: ignore[assignment]  # Partial update permits None.
    position: int | None = None  # type: ignore[assignment]  # Partial update permits None.


class Plane(PlaneBase, table=True):
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    owner_id: uuid.UUID = Field(
        foreign_key="user.id", nullable=False, ondelete="CASCADE"
    )
    owner: User | None = Relationship(back_populates="planes")
    folder_id: uuid.UUID | None = Field(
        default=None, foreign_key="planefolder.id", ondelete="SET NULL", nullable=True
    )
    folder: Optional["PlaneFolder"] = Relationship(back_populates="planes")
    created_at: datetime | None = Field(  # type: ignore[call-overload]  # SQLModel omits type instances.
        default_factory=get_datetime_utc,
        sa_type=DateTime(timezone=True),
    )
    frontend_data: dict[str, Any] | None = _jsonb_field()
    sticky_notes: list["StickyNote"] = Relationship(
        back_populates="plane", cascade_delete=True
    )
    text_fields: list["TextField"] = Relationship(
        back_populates="plane", cascade_delete=True
    )
    collections: list["DataCollection"] = Relationship(
        back_populates="plane", cascade_delete=True
    )
    shared_with: list["PlaneShare"] = Relationship(
        back_populates="plane",
        sa_relationship_kwargs={"foreign_keys": "[PlaneShare.plane_id]"},
        cascade_delete=True,
    )


class PlaneShare(SQLModel, table=True):
    __tablename__ = "planeshare"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    plane_id: uuid.UUID = Field(
        foreign_key="plane.id", nullable=False, ondelete="CASCADE"
    )
    user_id: uuid.UUID = Field(
        foreign_key="user.id", nullable=False, ondelete="CASCADE"
    )
    created_at: datetime | None = Field(  # type: ignore[call-overload]  # SQLModel omits type instances.
        default_factory=get_datetime_utc,
        sa_type=DateTime(timezone=True),
    )
    plane: Plane | None = Relationship(
        back_populates="shared_with",
        sa_relationship_kwargs={"foreign_keys": "[PlaneShare.plane_id]"},
    )
    user: User | None = Relationship(
        sa_relationship_kwargs={"overlaps": "shared_planes"}
    )


class PlaneShareCreate(SQLModel):
    user_id: uuid.UUID


class PlaneSharePublic(SQLModel):
    user: UserPublic


# --- Shared canvas note fields (StickyNote and TextField are identical) ---
class CanvasNoteBase(SQLModel):
    i: int = 0
    j: int = 0
    di: int = 1
    dj: int = 1
    content: str | None = None
    color: str | None = Field(default=None, max_length=50)
    fmt_bold: bool | None = None
    fmt_italic: bool | None = None
    fmt_underline: bool | None = None
    fmt_font_size: int | None = None
    hyperlink: str | None = None


# --- StickyNote ---
class StickyNoteBase(CanvasNoteBase):
    pass


class StickyNoteCreate(ClientIdCreate, CanvasNoteBase):
    pass


class StickyNoteUpdate(CanvasNoteBase):
    pass


class StickyNote(StickyNoteBase, table=True):
    __tablename__ = "sticky_note"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    plane_id: uuid.UUID = Field(
        foreign_key="plane.id", nullable=False, ondelete="CASCADE"
    )
    created_at: datetime | None = Field(  # type: ignore[call-overload]  # SQLModel omits type instances.
        default_factory=get_datetime_utc, sa_type=DateTime(timezone=True)
    )
    plane: Plane | None = Relationship(back_populates="sticky_notes")


class StickyNotePublic(StickyNoteBase):
    id: uuid.UUID
    plane_id: uuid.UUID


# --- TextField ---
class TextFieldBase(CanvasNoteBase):
    pass


class TextFieldCreate(ClientIdCreate, CanvasNoteBase):
    pass


class TextFieldUpdate(CanvasNoteBase):
    pass


class TextField(TextFieldBase, table=True):
    __tablename__ = "text_field"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    plane_id: uuid.UUID = Field(
        foreign_key="plane.id", nullable=False, ondelete="CASCADE"
    )
    created_at: datetime | None = Field(  # type: ignore[call-overload]  # SQLModel omits type instances.
        default_factory=get_datetime_utc, sa_type=DateTime(timezone=True)
    )
    plane: Plane | None = Relationship(back_populates="text_fields")


class TextFieldPublic(TextFieldBase):
    id: uuid.UUID
    plane_id: uuid.UUID


# --- DataCollection ---
class DataCollectionBase(SQLModel):
    i: int = 0
    j: int = 0
    name: str = Field(min_length=1, max_length=255)
    color: str | None = Field(default=None, max_length=50)


class DataCollectionCreate(ClientIdCreate, DataCollectionBase):
    pass


class DataCollectionUpdate(DataCollectionBase):
    name: str | None = Field(default=None, min_length=1, max_length=255)  # type: ignore[assignment]  # Partial update permits None.


class DataCollection(DataCollectionBase, table=True):
    __tablename__ = "data_collection"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    plane_id: uuid.UUID = Field(
        foreign_key="plane.id", nullable=False, ondelete="CASCADE"
    )
    created_at: datetime | None = Field(  # type: ignore[call-overload]  # SQLModel omits type instances.
        default_factory=get_datetime_utc, sa_type=DateTime(timezone=True)
    )
    plane: Plane | None = Relationship(back_populates="collections")


class DataCollectionPublic(DataCollectionBase):
    id: uuid.UUID
    plane_id: uuid.UUID


class PlanePublic(PlaneBase):
    id: uuid.UUID
    owner_id: uuid.UUID
    owner: UserPublic
    created_at: datetime | None = None
    sticky_notes: list[StickyNotePublic] = []
    text_fields: list[TextFieldPublic] = []
    collections: list[DataCollectionPublic] = []
    shared_with: list[UserPublic] = []


class PlanesPublic(SQLModel):
    data: list[PlanePublic]
    count: int


# --- PlaneFolder (groups planes in the Organization tab strip / overview) ---
class PlaneFolderBase(SQLModel):
    name: str = Field(min_length=1, max_length=255)
    position: int = 0


class PlaneFolderCreate(ClientIdCreate, PlaneFolderBase):
    pass


class PlaneFolderUpdate(PlaneFolderBase):
    name: str | None = Field(default=None, min_length=1, max_length=255)  # type: ignore[assignment]  # Partial update permits None.
    position: int | None = None  # type: ignore[assignment]  # Partial update permits None.


class PlaneFolder(PlaneFolderBase, table=True):
    __tablename__ = "planefolder"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    owner_id: uuid.UUID = Field(
        foreign_key="user.id", nullable=False, ondelete="CASCADE"
    )
    owner: User | None = Relationship(back_populates="plane_folders")
    created_at: datetime | None = Field(  # type: ignore[call-overload]  # SQLModel omits type instances.
        default_factory=get_datetime_utc,
        sa_type=DateTime(timezone=True),
    )
    # Deleting a folder un-folders its planes (folder_id -> NULL); never deletes.
    planes: list["Plane"] = Relationship(back_populates="folder")


class PlaneFolderPublic(PlaneFolderBase):
    id: uuid.UUID
    owner_id: uuid.UUID
    created_at: datetime | None = None


class PlaneFoldersPublic(SQLModel):
    data: list[PlaneFolderPublic]
    count: int


# ============================================================================
# LabMaterial
# ============================================================================
class LabMaterialBase(SQLModel):
    name: str = Field(min_length=1, max_length=255)
    category: str | None = Field(default=None, max_length=50)
    type: str | None = Field(default=None, max_length=100)
    cas_number: str | None = Field(default=None, max_length=255)
    pubchem_cid: str | None = Field(default=None, max_length=255)
    molecular_weight: float | None = None
    density: float | None = None
    density_unit: str = Field(default="g/cm3", max_length=50)
    supplier: str | None = Field(default=None, max_length=255)
    supplier_number: str | None = Field(default=None, max_length=255)
    inventory_label: str | None = Field(default=None, max_length=255)
    purity: str | None = Field(default=None, max_length=255)
    state_at_rt: str | None = Field(default=None, max_length=50)
    substrate_rigidity: str | None = Field(default=None, max_length=50)
    height_mm: str | None = Field(default=None, max_length=50)
    notes: str | None = None
    plane_id: uuid.UUID | None = Field(
        default=None, foreign_key="plane.id", ondelete="SET NULL"
    )


class LabMaterialCreate(ClientIdCreate, LabMaterialBase):
    pass


class LabMaterialUpdate(LabMaterialBase):
    name: str | None = Field(default=None, min_length=1, max_length=255)  # type: ignore[assignment]  # Partial update permits None.


class LabMaterial(LabMaterialBase, table=True):
    __tablename__ = "lab_material"
    # An inventory label is the lab-unique identifier of a chemical (it becomes
    # `PlainsMaterial.lab_id` in NOMAD), so at most one material per owner may
    # carry a given one. This is what makes the chemicals materializer's
    # get-or-create safe, and "one NOMAD entity per unique lab ID" an invariant
    # of the data rather than of the exporter. Partial: unlabelled materials
    # (the legacy inventory rows) are unconstrained.
    __table_args__ = (
        Index(
            "ix_lab_material_owner_inventory_label",
            "owner_id",
            "inventory_label",
            unique=True,
            postgresql_where=text("inventory_label IS NOT NULL"),
        ),
    )
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    owner_id: uuid.UUID = Field(
        foreign_key="user.id", nullable=False, ondelete="CASCADE"
    )
    owner: User | None = Relationship(back_populates="materials")
    created_at: datetime | None = Field(  # type: ignore[call-overload]  # SQLModel omits type instances.
        default_factory=get_datetime_utc,
        sa_type=DateTime(timezone=True),
    )
    frontend_data: dict[str, Any] | None = _jsonb_field()
    # PubChem CIDs of the individual components of a mixture (e.g. PEDOT:PSS).
    # Scientific data, not UI state, hence its own column rather than a corner
    # of `frontend_data`.
    component_cids: list[str] | None = _jsonb_field()

    # ── PubChem enrichment ────────────────────────────────────────────────
    # Fetched once from PUG-REST and cached here (see
    # `app/services/pubchem_enrichment.py`). Deliberately NOT on
    # `LabMaterialBase`: these are backend-derived, so keeping them off
    # `LabMaterialCreate`/`LabMaterialUpdate` means a frontend write can never
    # clobber them.
    #
    # `molecular_formula` is load-bearing, not decorative. The NOMAD export
    # emits substance sections with `load_data: False`, which makes
    # `baseclasses` skip the PubChem fetch entirely -- so if we do not supply a
    # formula, nobody does, and NOMAD's `CompositeSystem.normalize` blows up on
    # `Formula(None)`.
    molecular_formula: str | None = Field(default=None, max_length=255)
    iupac_name: str | None = None
    smiles: str | None = None
    inchi: str | None = None
    inchi_key: str | None = Field(default=None, max_length=255)
    pubchem_name: str | None = Field(default=None, max_length=255)
    monoisotopic_mass: float | None = None
    # Set only on a successful fetch, so a failed one stays retryable.
    pubchem_synced_at: datetime | None = Field(  # type: ignore[call-overload]  # SQLModel omits type instances.
        default=None, sa_type=DateTime(timezone=True)
    )
    # Which CID the cached data above actually came from. Needed as its own
    # column: comparing against `pubchem_cid` would be circular, since a
    # successful sync writes that field itself — so an edited CID would always
    # look up-to-date and never be re-fetched.
    pubchem_synced_cid: str | None = Field(default=None, max_length=255)


class LabMaterialPublic(LabMaterialBase):
    id: uuid.UUID
    owner_id: uuid.UUID
    molecular_formula: str | None = None
    iupac_name: str | None = None
    smiles: str | None = None
    inchi: str | None = None
    inchi_key: str | None = None
    pubchem_name: str | None = None
    monoisotopic_mass: float | None = None
    created_at: datetime | None = None


class LabMaterialsPublic(SQLModel):
    data: list[LabMaterialPublic]
    count: int


# ============================================================================
# LabSolution
# ============================================================================
class SolutionComponentBase(SQLModel):
    amount: float
    unit: str = Field(max_length=50)
    material_id: uuid.UUID | None = Field(
        default=None, foreign_key="lab_material.id", ondelete="SET NULL"
    )
    solution_ref_id: uuid.UUID | None = Field(
        default=None, foreign_key="lab_solution.id", ondelete="SET NULL"
    )


class SolutionComponentCreate(ClientIdCreate, SolutionComponentBase):
    pass


class SolutionComponent(SolutionComponentBase, table=True):
    __tablename__ = "solutioncomponent"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    solution_id: uuid.UUID = Field(
        foreign_key="lab_solution.id", nullable=False, ondelete="CASCADE"
    )
    solution: Optional["LabSolution"] = Relationship(
        back_populates="components",
        sa_relationship_kwargs={"foreign_keys": "[SolutionComponent.solution_id]"},
    )

    # ── Materializer-owned composition metadata ─────────────────────────────
    # Deliberately NOT on `SolutionComponentBase`: only the chemicals
    # materializer writes these, so keeping them off `Create`/`Update` means a
    # frontend write can never clobber them.
    #
    # Which recipe list this component came from. The NOMAD exporter routes
    # rows into the solvent/solute/additive/other_solution buckets by this
    # instead of guessing from the material's type. Null on rows the GUI
    # created directly (outside the chemicals materializer); the exporter then
    # falls back to the old type-based inference.
    # Vocabulary: "solvent", "solute", "stock" (a mixed-in LabSolution batch),
    # "commercial" (a mixed-in commercial product, materialized as a
    # LabMaterial).
    role: str | None = Field(default=None, max_length=20)
    # The recipe's ratio for this row (solvent volumeRatio / stock share). The
    # `amount` column already carries the absolute, batch-scaled quantity;
    # this keeps the recipe-level ratio too, so the recipe is reconstructable
    # from the archive alone.
    amount_relative: float | None = None


class SolutionComponentPublic(SolutionComponentBase):
    id: uuid.UUID


class LabSolutionBase(SQLModel):
    name: str = Field(min_length=1, max_length=255)
    type: str | None = Field(default=None, max_length=100)
    # Unbounded: a materialized batch joins the recipe's two handling fields
    # (preparation + before-use), which 255 characters truncates.
    handling: str | None = None
    storage: str | None = Field(default=None, max_length=255)
    creation_time: datetime | None = Field(  # type: ignore[call-overload]  # SQLModel omits type instances.
        default=None, sa_type=DateTime(timezone=True)
    )
    notes: str | None = None
    plane_id: uuid.UUID | None = Field(
        default=None, foreign_key="plane.id", ondelete="SET NULL"
    )
    # The vial label the user gave this batch in the Experiment chemicals step.
    # Becomes `PlainsSolution.lab_id`, which is how the batch is found in NOMAD.
    inventory_label: str | None = Field(default=None, max_length=255)
    # Volume actually prepared (mL). All component amounts are scaled to it.
    total_volume_ml: float | None = None
    # The `process_solution_recipe` this batch was mixed from. Deliberately a
    # bare UUID with no foreign key: a recipe is process-scoped and may be
    # edited or deleted independently of a batch that was really prepared, and
    # an FK here would resurrect the masked-500 class of bug documented in
    # CLAUDE.md for `lab_substrate.substrate_material_id`.
    source_recipe_id: uuid.UUID | None = Field(default=None, index=True)


class LabSolutionCreate(ClientIdCreate, LabSolutionBase):
    components: list[SolutionComponentCreate] = []


class LabSolutionUpdate(LabSolutionBase):
    name: str | None = Field(default=None, min_length=1, max_length=255)  # type: ignore[assignment]  # Partial update permits None.


class LabSolution(LabSolutionBase, table=True):
    __tablename__ = "lab_solution"
    # Same rationale as `LabMaterial`: a vial label identifies one batch.
    __table_args__ = (
        Index(
            "ix_lab_solution_owner_inventory_label",
            "owner_id",
            "inventory_label",
            unique=True,
            postgresql_where=text("inventory_label IS NOT NULL"),
        ),
    )
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    owner_id: uuid.UUID = Field(
        foreign_key="user.id", nullable=False, ondelete="CASCADE"
    )
    owner: User | None = Relationship(back_populates="solutions")
    created_at: datetime | None = Field(  # type: ignore[call-overload]  # SQLModel omits type instances.
        default_factory=get_datetime_utc,
        sa_type=DateTime(timezone=True),
    )
    frontend_data: dict[str, Any] | None = _jsonb_field()
    components: list[SolutionComponent] = Relationship(
        back_populates="solution",
        cascade_delete=True,
        sa_relationship_kwargs={"foreign_keys": "[SolutionComponent.solution_id]"},
    )


class LabSolutionPublic(LabSolutionBase):
    id: uuid.UUID
    owner_id: uuid.UUID
    created_at: datetime | None = None
    components: list[SolutionComponentPublic] = []


class LabSolutionsPublic(SQLModel):
    data: list[LabSolutionPublic]
    count: int


# ============================================================================
# Process
# ============================================================================
class ProcessBase(SQLModel):
    name: str = Field(min_length=1, max_length=255)
    description: str | None = None
    skip_chemistry: bool = False
    plane_id: uuid.UUID | None = Field(
        default=None, foreign_key="plane.id", ondelete="SET NULL"
    )
    collection_id: uuid.UUID | None = Field(
        default=None, foreign_key="data_collection.id", ondelete="SET NULL"
    )


class ProcessCreate(ClientIdCreate, ProcessBase):
    pass


class ProcessUpdate(ProcessBase):
    name: str | None = Field(default=None, min_length=1, max_length=255)  # type: ignore[assignment]  # Partial update permits None.


class Process(ProcessBase, table=True):
    __tablename__ = "process"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    owner_id: uuid.UUID = Field(
        foreign_key="user.id", nullable=False, ondelete="CASCADE"
    )
    owner: User | None = Relationship(back_populates="processes")
    created_at: datetime | None = Field(  # type: ignore[call-overload]  # SQLModel omits type instances.
        default_factory=get_datetime_utc, sa_type=DateTime(timezone=True)
    )
    frontend_data: dict[str, Any] | None = _jsonb_field()
    inline_substrates: list["ProcessInlineSubstrate"] = Relationship(
        back_populates="process", cascade_delete=True
    )
    substrate_dimensions: list["ProcessSubstrateDimension"] = Relationship(
        back_populates="process", cascade_delete=True
    )
    recipes: list["ProcessSolutionRecipe"] = Relationship(
        back_populates="process", cascade_delete=True
    )
    steps: list["ProcessStep"] = Relationship(
        back_populates="process", cascade_delete=True
    )
    stacks: list["ProcessGeneratedStack"] = Relationship(
        back_populates="process", cascade_delete=True
    )


class ProcessInlineSubstrateBase(SQLModel):
    name: str = Field(max_length=255)
    rigidity: str | None = Field(default=None, max_length=50)
    length_cm: str | None = Field(default=None, max_length=50)
    width_cm: str | None = Field(default=None, max_length=50)
    height_mm: str | None = Field(default=None, max_length=50)
    surface_roughness_rms_nm: str | None = Field(default=None, max_length=50)


class ProcessInlineSubstrateCreate(ClientIdCreate, ProcessInlineSubstrateBase):
    pass


class ProcessInlineSubstrate(ProcessInlineSubstrateBase, table=True):
    __tablename__ = "process_inline_substrate"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    process_id: uuid.UUID = Field(
        foreign_key="process.id", nullable=False, ondelete="CASCADE"
    )
    process: Process | None = Relationship(back_populates="inline_substrates")


class ProcessInlineSubstratePublic(ProcessInlineSubstrateBase):
    id: uuid.UUID


class ProcessSubstrateDimensionBase(SQLModel):
    material_id: uuid.UUID = Field(foreign_key="lab_material.id", ondelete="CASCADE")
    length_cm: str | None = Field(default=None, max_length=50)
    width_cm: str | None = Field(default=None, max_length=50)
    height_mm: str | None = Field(default=None, max_length=50)
    surface_roughness_rms_nm: str | None = Field(default=None, max_length=50)


class ProcessSubstrateDimensionCreate(ClientIdCreate, ProcessSubstrateDimensionBase):
    pass


class ProcessSubstrateDimension(ProcessSubstrateDimensionBase, table=True):
    __tablename__ = "process_substrate_dimension"
    __table_args__ = (UniqueConstraint("process_id", "material_id"),)
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    process_id: uuid.UUID = Field(
        foreign_key="process.id", nullable=False, ondelete="CASCADE"
    )
    process: Process | None = Relationship(back_populates="substrate_dimensions")


class ProcessSubstrateDimensionPublic(ProcessSubstrateDimensionBase):
    id: uuid.UUID


# --- Recipes ---
class ProcessSolutionRecipeBase(SQLModel):
    name: str = Field(max_length=255)
    type: str | None = Field(default=None, max_length=100)
    is_commercial: bool = False
    commercial_name: str | None = Field(default=None, max_length=255)
    supplier_number: str | None = Field(default=None, max_length=255)
    handling_preparation: str | None = None
    handling_before_use: str | None = None
    total_solvent_volume_ml: str = Field(default="", max_length=50)


class RecipeSolventBase(SQLModel):
    name: str = Field(max_length=255)
    pubchem_cid: str | None = Field(default=None, max_length=255)
    # For mixtures (e.g. PEDOT:PSS): PubChem CIDs of the individual components
    component_cids: list[str] | None = Field(
        default=None, sa_column=Column(JSONB, nullable=True)
    )
    molar_mass: float | None = None
    density: float | None = None
    volume_ratio: float = 0
    color: str = Field(default="", max_length=50)


class RecipeSolventCreate(ClientIdCreate, RecipeSolventBase):
    pass


class RecipeSolvent(RecipeSolventBase, table=True):
    __tablename__ = "recipe_solvent"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    recipe_id: uuid.UUID = Field(
        foreign_key="process_solution_recipe.id", nullable=False, ondelete="CASCADE"
    )
    recipe: Optional["ProcessSolutionRecipe"] = Relationship(back_populates="solvents")


class RecipeSolventPublic(RecipeSolventBase):
    id: uuid.UUID


class RecipeSoluteBase(SQLModel):
    name: str = Field(max_length=255)
    pubchem_cid: str | None = Field(default=None, max_length=255)
    # For mixtures (e.g. PEDOT:PSS): PubChem CIDs of the individual components
    component_cids: list[str] | None = Field(
        default=None, sa_column=Column(JSONB, nullable=True)
    )
    molar_mass: float | None = None
    density: float | None = None
    amount: str = Field(default="", max_length=50)
    unit: str = Field(default="mg", max_length=50)
    color: str = Field(default="", max_length=50)


class RecipeSoluteCreate(ClientIdCreate, RecipeSoluteBase):
    pass


class RecipeSolute(RecipeSoluteBase, table=True):
    __tablename__ = "recipe_solute"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    recipe_id: uuid.UUID = Field(
        foreign_key="process_solution_recipe.id", nullable=False, ondelete="CASCADE"
    )
    recipe: Optional["ProcessSolutionRecipe"] = Relationship(back_populates="solutes")


class RecipeSolutePublic(RecipeSoluteBase):
    id: uuid.UUID


class RecipeAddedSolutionBase(SQLModel):
    referenced_recipe_id: uuid.UUID | None = Field(
        default=None, foreign_key="process_solution_recipe.id", ondelete="SET NULL"
    )
    volume_ml: str = Field(default="", max_length=50)


class RecipeAddedSolutionCreate(ClientIdCreate, RecipeAddedSolutionBase):
    pass


class RecipeAddedSolution(RecipeAddedSolutionBase, table=True):
    __tablename__ = "recipe_added_solution"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    recipe_id: uuid.UUID = Field(
        foreign_key="process_solution_recipe.id", nullable=False, ondelete="CASCADE"
    )
    recipe: Optional["ProcessSolutionRecipe"] = Relationship(
        back_populates="added_solutions",
        sa_relationship_kwargs={"foreign_keys": "[RecipeAddedSolution.recipe_id]"},
    )


class RecipeAddedSolutionPublic(RecipeAddedSolutionBase):
    id: uuid.UUID


class ProcessSolutionRecipeCreate(ClientIdCreate, ProcessSolutionRecipeBase):
    solvents: list[RecipeSolventCreate] = []
    solutes: list[RecipeSoluteCreate] = []
    added_solutions: list[RecipeAddedSolutionCreate] = []


class ProcessSolutionRecipe(ProcessSolutionRecipeBase, table=True):
    __tablename__ = "process_solution_recipe"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    process_id: uuid.UUID = Field(
        foreign_key="process.id", nullable=False, ondelete="CASCADE"
    )
    process: Process | None = Relationship(back_populates="recipes")
    solvents: list[RecipeSolvent] = Relationship(
        back_populates="recipe", cascade_delete=True
    )
    solutes: list[RecipeSolute] = Relationship(
        back_populates="recipe", cascade_delete=True
    )
    added_solutions: list[RecipeAddedSolution] = Relationship(
        back_populates="recipe",
        cascade_delete=True,
        sa_relationship_kwargs={"foreign_keys": "[RecipeAddedSolution.recipe_id]"},
    )


class ProcessSolutionRecipePublic(ProcessSolutionRecipeBase):
    id: uuid.UUID
    solvents: list[RecipeSolventPublic] = []
    solutes: list[RecipeSolutePublic] = []
    added_solutions: list[RecipeAddedSolutionPublic] = []


# --- ProcessStep ---
class ProcessStepBase(SQLModel):
    stage_index: int = 0
    step_index: int = 0
    name: str = Field(max_length=255)
    step_category: str = Field(max_length=50)
    color: str = Field(default="", max_length=50)
    material_id: uuid.UUID | None = Field(
        default=None, foreign_key="lab_material.id", ondelete="SET NULL"
    )
    solution_id: uuid.UUID | None = Field(
        default=None, foreign_key="lab_solution.id", ondelete="SET NULL"
    )
    chem_recipe_id: uuid.UUID | None = Field(
        default=None, foreign_key="process_solution_recipe.id", ondelete="SET NULL"
    )
    inline_material: dict[str, Any] | None = _jsonb_field()
    deposition_method_value: str | None = None
    deposition_method_mode: str | None = None
    deposition_start_time_value: str | None = None
    deposition_start_time_mode: str | None = None
    substrate_temp_value: str | None = None
    substrate_temp_mode: str | None = None
    deposition_atmosphere_value: str | None = None
    deposition_atmosphere_mode: str | None = None
    deposition_parameters_value: str | None = None
    deposition_parameters_mode: str | None = None
    solution_volume_value: str | None = None
    solution_volume_mode: str | None = None
    drying_method_value: str | None = None
    drying_method_mode: str | None = None
    annealing_start_time_value: str | None = None
    annealing_start_time_mode: str | None = None
    annealing_time_value: str | None = None
    annealing_time_mode: str | None = None
    annealing_temp_value: str | None = None
    annealing_temp_mode: str | None = None
    annealing_atmosphere_value: str | None = None
    annealing_atmosphere_mode: str | None = None
    notes: str | None = None


class ProcessStepCreate(ClientIdCreate, ProcessStepBase):
    pass


class ProcessStep(ProcessStepBase, table=True):
    __tablename__ = "process_step"
    __table_args__ = (UniqueConstraint("process_id", "stage_index", "step_index"),)
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    process_id: uuid.UUID = Field(
        foreign_key="process.id", nullable=False, ondelete="CASCADE"
    )
    process: Process | None = Relationship(back_populates="steps")


class ProcessStepPublic(ProcessStepBase):
    id: uuid.UUID


# --- Generated stacks ---
class ProcessGeneratedStackBase(SQLModel):
    combination: int = 0
    architecture: str | None = Field(default=None, max_length=255)
    build_device: str | None = Field(default=None, max_length=10)
    pixel_area_cm2: str | None = Field(default=None, max_length=50)
    number_of_pixels: str | None = Field(default=None, max_length=50)
    is_deleted: bool = False


class ProcessGeneratedStackLayerBase(SQLModel):
    layer_index: int = 0
    # Reference to the ProcessStep (or substrate) this layer was generated
    # from. Stack combinations share source steps, so this CANNOT be the row
    # PK — the GUI keys layers by step for metadata generation and edits.
    step_ref: str | None = Field(default=None, max_length=64)
    name: str = Field(default="", max_length=255)
    color: str = Field(default="", max_length=50)
    is_substrate: bool = False
    layer_type: str = Field(default="", max_length=100)
    thickness_nm: str = Field(default="", max_length=50)
    bandgap_ev: str = Field(default="", max_length=50)
    perovskite_a: str = Field(default="", max_length=255)
    perovskite_b: str = Field(default="", max_length=255)
    perovskite_x: str = Field(default="", max_length=255)
    # Source material/solution type (lowercased); drives molecule/polymer-only fields.
    material_type: str = Field(default="", max_length=100)
    # HOMO / LUMO energy levels (eV) — optional, only for molecule/polymer layers.
    homo_ev: str = Field(default="", max_length=50)
    lumo_ev: str = Field(default="", max_length=50)


class ProcessGeneratedStackLayerCreate(ClientIdCreate, ProcessGeneratedStackLayerBase):
    pass


class ProcessGeneratedStackLayer(ProcessGeneratedStackLayerBase, table=True):
    __tablename__ = "process_generated_stack_layer"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    stack_id: uuid.UUID = Field(
        foreign_key="process_generated_stack.id", nullable=False, ondelete="CASCADE"
    )
    stack: Optional["ProcessGeneratedStack"] = Relationship(back_populates="layers")


class ProcessGeneratedStackLayerPublic(ProcessGeneratedStackLayerBase):
    id: uuid.UUID


class ProcessGeneratedStackCreate(ClientIdCreate, ProcessGeneratedStackBase):
    layers: list[ProcessGeneratedStackLayerCreate] = []


class ProcessGeneratedStack(ProcessGeneratedStackBase, table=True):
    __tablename__ = "process_generated_stack"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    process_id: uuid.UUID = Field(
        foreign_key="process.id", nullable=False, ondelete="CASCADE"
    )
    process: Process | None = Relationship(back_populates="stacks")
    layers: list[ProcessGeneratedStackLayer] = Relationship(
        back_populates="stack", cascade_delete=True
    )


class ProcessGeneratedStackPublic(ProcessGeneratedStackBase):
    id: uuid.UUID
    layers: list[ProcessGeneratedStackLayerPublic] = []


class ProcessPublic(ProcessBase):
    id: uuid.UUID
    owner_id: uuid.UUID
    created_at: datetime | None = None
    inline_substrates: list[ProcessInlineSubstratePublic] = []
    substrate_dimensions: list[ProcessSubstrateDimensionPublic] = []
    recipes: list[ProcessSolutionRecipePublic] = []
    steps: list[ProcessStepPublic] = []
    stacks: list[ProcessGeneratedStackPublic] = []


class ProcessesPublic(SQLModel):
    data: list[ProcessPublic]
    count: int


# ============================================================================
# Experiment
# ============================================================================
class LabSubstrateBase(SQLModel):
    name: str = Field(min_length=1, max_length=255)
    # Opaque reference chosen in the GUI: the frontend fills this with a
    # process inline-substrate id (not a lab_material id), so it must not
    # carry a foreign key — see init_db() which drops the legacy constraint.
    substrate_material_id: uuid.UUID | None = Field(default=None)
    notes: str | None = None
    outcome_status: str | None = Field(default=None, max_length=50)
    outcome_stopped_at_step: str | None = Field(default=None, max_length=50)
    outcome_discard_reason: str | None = None
    parameter_values: dict[str, Any] | None = _jsonb_field()


class LabSubstrateCreate(ClientIdCreate, LabSubstrateBase):
    pass


class LabSubstrate(LabSubstrateBase, table=True):
    __tablename__ = "lab_substrate"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    experiment_id: uuid.UUID = Field(
        foreign_key="experiment.id", nullable=False, ondelete="CASCADE"
    )
    experiment: Optional["Experiment"] = Relationship(back_populates="substrates")


class LabSubstratePublic(LabSubstrateBase):
    id: uuid.UUID


class ExperimentMaterialBase(SQLModel):
    material_id: uuid.UUID = Field(foreign_key="lab_material.id", ondelete="CASCADE")
    role: str | None = Field(default=None, max_length=100)


class ExperimentMaterial(ExperimentMaterialBase, table=True):
    __tablename__ = "experiment_material"
    __table_args__ = (UniqueConstraint("experiment_id", "material_id"),)
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    experiment_id: uuid.UUID = Field(
        foreign_key="experiment.id", nullable=False, ondelete="CASCADE"
    )
    experiment: Optional["Experiment"] = Relationship(back_populates="material_refs")


class ExperimentMaterialPublic(ExperimentMaterialBase):
    id: uuid.UUID


class ExperimentSolutionBase(SQLModel):
    solution_id: uuid.UUID = Field(foreign_key="lab_solution.id", ondelete="CASCADE")
    role: str | None = Field(default=None, max_length=100)


class ExperimentSolution(ExperimentSolutionBase, table=True):
    __tablename__ = "experiment_solution"
    __table_args__ = (UniqueConstraint("experiment_id", "solution_id"),)
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    experiment_id: uuid.UUID = Field(
        foreign_key="experiment.id", nullable=False, ondelete="CASCADE"
    )
    experiment: Optional["Experiment"] = Relationship(back_populates="solution_refs")


class ExperimentSolutionPublic(ExperimentSolutionBase):
    id: uuid.UUID


class ExperimentBase(SQLModel):
    name: str = Field(min_length=1, max_length=255)
    description: str | None = None
    notes: str | None = None
    plane_id: uuid.UUID | None = Field(
        default=None, foreign_key="plane.id", ondelete="SET NULL"
    )
    collection_id: uuid.UUID | None = Field(
        default=None, foreign_key="data_collection.id", ondelete="SET NULL"
    )
    process_id: uuid.UUID | None = Field(
        default=None, foreign_key="process.id", ondelete="SET NULL"
    )
    architecture: str | None = Field(default=None, max_length=100)
    substrate_material: str | None = Field(default=None, max_length=255)
    substrate_width: float | None = None
    substrate_length: float | None = None
    num_substrates: int | None = None
    devices_per_substrate: int | None = None
    device_area: float | None = None
    device_type: str | None = Field(default=None, max_length=50)
    device_layout_image: str | None = None
    # Start and end of the experiment. Both carry a time of day: they are derived
    # from the Processing table's step times (the first step's start and the "end
    # of experiment" cell), and the deposition steps' durations are measured
    # against them, which a date alone could not support.
    date: datetime | None = None
    end_date: datetime | None = None
    has_results: bool = False
    has_completed_upload: bool = False
    chemicals_prep: dict[str, Any] | None = _jsonb_field()
    processing_times: dict[str, Any] | None = _jsonb_field()


class ExperimentCreate(ClientIdCreate, ExperimentBase):
    substrates: list[LabSubstrateCreate] = []


class ExperimentUpdate(ExperimentBase):
    name: str | None = Field(default=None, min_length=1, max_length=255)  # type: ignore[assignment]  # Partial update permits None.


class Experiment(ExperimentBase, table=True):
    __tablename__ = "experiment"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    owner_id: uuid.UUID = Field(
        foreign_key="user.id", nullable=False, ondelete="CASCADE"
    )
    owner: User | None = Relationship(back_populates="experiments")
    created_at: datetime | None = Field(  # type: ignore[call-overload]  # SQLModel omits type instances.
        default_factory=get_datetime_utc,
        sa_type=DateTime(timezone=True),
    )
    frontend_data: dict[str, Any] | None = _jsonb_field()
    substrates: list[LabSubstrate] = Relationship(
        back_populates="experiment", cascade_delete=True
    )
    material_refs: list[ExperimentMaterial] = Relationship(
        back_populates="experiment", cascade_delete=True
    )
    solution_refs: list[ExperimentSolution] = Relationship(
        back_populates="experiment", cascade_delete=True
    )


class ExperimentPublic(ExperimentBase):
    id: uuid.UUID
    owner_id: uuid.UUID
    created_at: datetime | None = None
    substrates: list[LabSubstratePublic] = []
    material_refs: list[ExperimentMaterialPublic] = []
    solution_refs: list[ExperimentSolutionPublic] = []


class ExperimentsPublic(SQLModel):
    data: list[ExperimentPublic]
    count: int


class EntityRefList(SQLModel):
    ids: list[uuid.UUID] = []


# ============================================================================
# ExperimentResults
# ============================================================================
class MeasurementFileBase(SQLModel):
    filename: str = Field(min_length=1, max_length=255)
    file_type: str = Field(max_length=50)
    file_path: str | None = None
    notes: str | None = None
    device_name: str | None = Field(default=None, max_length=255)
    cell: str | None = Field(default=None, max_length=255)
    pixel_label: str | None = Field(default=None, max_length=255)
    value: float | None = None
    voc: float | None = None
    jsc: float | None = None
    ff: float | None = None
    # Additional instrument-reported JV metrics (never recalculated).
    vmpp: float | None = None
    jmpp: float | None = None
    pmpp: float | None = None
    rs: float | None = None
    rsh: float | None = None
    # Raw FW/RV voltage/current-density sweep points for this record's direction
    # (``[{"v": ..., "j": ...}, ...]``). Empty/absent when no curve was captured.
    curve: list[dict[str, Any]] | None = _jsonb_field()
    # Fields whose value is authoritative after a researcher correction. Snapshot
    # syncs (``replace_measurement_files``) never overwrite these with stale
    # pre-correction values.
    corrected_fields: list[str] | None = _jsonb_field()
    # mW/cm². The instrument files do not record the illumination, but NOMAD needs
    # it (it is what efficiency is measured against). Defaults to 1 sun, AM 1.5G.
    illumination_intensity: float | None = None
    measurement_date: str | None = Field(default=None, max_length=100)
    measurement_user: str | None = Field(default=None, max_length=255)
    # Persistent, stable group membership. Null = explicitly unassigned. The
    # group must belong to the same ExperimentResults (validated on save).
    device_group_id: uuid.UUID | None = Field(
        default=None, foreign_key="devicegroup.id", ondelete="SET NULL"
    )
    # Structured import metadata (exploratory import of CHOSE JV / summary
    # datasets). Null/unknown is the default for pre-existing rows and for
    # measurements parsed by the native scanner, which does not set these.
    direction: str | None = Field(default=None, max_length=8)
    in_summary: bool | None = (
        None  # None = unknown, True = in summary, False = additional
    )
    batch: str | None = Field(default=None, max_length=255)
    substrate_group: str | None = Field(default=None, max_length=255)
    # Durable provenance. ``source_file_id`` links a measurement to its
    # stored original source file; ``source_record_locator`` distinguishes
    # multiple measurements extracted from the same source (e.g. FW/RV rows or
    # summary rows). Null = no durable provenance (historical records).
    source_file_id: uuid.UUID | None = Field(
        default=None, foreign_key="imported_source_file.id", ondelete="SET NULL"
    )
    source_record_locator: str | None = Field(default=None, max_length=512)
    # True = a local-only imported measurement that is NOT part of a remote
    # NOMAD upload. Null/false = normal (historically uploaded when the parent
    # result carries an upload id).
    local_only: bool | None = None
    # True = excluded from future scientific analyses/rankings. The observation
    # remains visible, retrievable and restorable; the original evidence is never
    # deleted.
    excluded: bool = False


class MeasurementFileCreate(ClientIdCreate, MeasurementFileBase):
    pass


class MeasurementFile(MeasurementFileBase, table=True):
    __tablename__ = "measurementfile"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    results_id: uuid.UUID = Field(
        foreign_key="experimentresults.id", nullable=False, ondelete="CASCADE"
    )
    results: Optional["ExperimentResults"] = Relationship(
        back_populates="measurement_files"
    )
    device_group: Optional["DeviceGroup"] = Relationship(
        back_populates="measurement_files"
    )


class MeasurementFilePublic(MeasurementFileBase):
    id: uuid.UUID


class DeviceGroupBase(SQLModel):
    name: str = Field(min_length=1, max_length=255)
    substrate_name: str | None = Field(default=None, max_length=255)
    assigned_substrate_id: uuid.UUID | None = None
    suggested_substrate_id: uuid.UUID | None = None
    match_score: float | None = None


class DeviceGroupCreate(ClientIdCreate, DeviceGroupBase):
    pass


class DeviceGroup(DeviceGroupBase, table=True):
    __tablename__ = "devicegroup"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    results_id: uuid.UUID = Field(
        foreign_key="experimentresults.id", nullable=False, ondelete="CASCADE"
    )
    results: Optional["ExperimentResults"] = Relationship(
        back_populates="device_groups"
    )
    measurement_files: list["MeasurementFile"] = Relationship(
        back_populates="device_group"
    )


class DeviceGroupPublic(DeviceGroupBase):
    id: uuid.UUID


class ExperimentResultsBase(SQLModel):
    notes: str | None = None
    plane_id: uuid.UUID | None = Field(
        default=None, foreign_key="plane.id", ondelete="SET NULL"
    )
    collection_id: uuid.UUID | None = Field(
        default=None, foreign_key="data_collection.id", ondelete="SET NULL"
    )
    grouping_strategy: str | None = Field(default=None, max_length=50)
    matching_strategy: str | None = Field(default=None, max_length=50)
    nomad_upload_id: str | None = Field(default=None, max_length=255)
    nomad_upload_time: datetime | None = Field(  # type: ignore[call-overload]  # SQLModel omits type instances.
        default=None, sa_type=DateTime(timezone=True)
    )
    nomad_upload_status: str | None = Field(default=None, max_length=50)
    nomad_entries: int | None = None


class ExperimentResultsCreate(ClientIdCreate, ExperimentResultsBase):
    measurement_files: list[MeasurementFileCreate] = []
    device_groups: list[DeviceGroupCreate] = []


class ExperimentResultsUpdate(ExperimentResultsBase):
    pass


class ExperimentResults(ExperimentResultsBase, table=True):
    __tablename__ = "experimentresults"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    experiment_id: uuid.UUID = Field(
        foreign_key="experiment.id", nullable=False, ondelete="CASCADE"
    )
    owner_id: uuid.UUID = Field(
        foreign_key="user.id", nullable=False, ondelete="CASCADE"
    )
    owner: User | None = Relationship(back_populates="results")
    created_at: datetime | None = Field(  # type: ignore[call-overload]  # SQLModel omits type instances.
        default_factory=get_datetime_utc,
        sa_type=DateTime(timezone=True),
    )
    frontend_data: dict[str, Any] | None = _jsonb_field()
    measurement_files: list[MeasurementFile] = Relationship(
        back_populates="results", cascade_delete=True
    )
    device_groups: list[DeviceGroup] = Relationship(
        back_populates="results", cascade_delete=True
    )


class ExperimentResultsPublic(ExperimentResultsBase):
    id: uuid.UUID
    experiment_id: uuid.UUID
    owner_id: uuid.UUID
    created_at: datetime | None = None
    measurement_files: list[MeasurementFilePublic] = []
    device_groups: list[DeviceGroupPublic] = []


class ExperimentResultsListPublic(SQLModel):
    data: list[ExperimentResultsPublic]
    count: int


# ============================================================================
# Durable imported source files
# ============================================================================
# Original bytes of files included in a confirmed import, stored on disk under
# an internal id and described here. ``experiment_id`` ties each source to its
# destination experiment (authorization + provenance); ``import_id`` groups one
# confirmation operation. Rows are immutable; they are removed only when the
# owning experiment is hard-deleted.
class ImportedSourceFileBase(SQLModel):
    experiment_id: uuid.UUID = Field(
        foreign_key="experiment.id", nullable=False, ondelete="CASCADE", index=True
    )
    import_id: uuid.UUID = Field(nullable=False, index=True)
    original_filename: str = Field(max_length=255)
    relative_path: str | None = Field(default=None, max_length=512)
    size: int = 0
    sha256: str = Field(max_length=64)
    file_type: str | None = Field(default=None, max_length=50)


class ImportedSourceFile(ImportedSourceFileBase, table=True):
    __tablename__ = "imported_source_file"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    created_at: datetime | None = Field(  # type: ignore[call-overload]  # SQLModel omits type instances.
        default_factory=get_datetime_utc,
        sa_type=DateTime(timezone=True),
    )


class ImportedSourceFilePublic(ImportedSourceFileBase):
    id: uuid.UUID
    created_at: datetime | None = None


# Physical source bytes are removed by the caller (``source_store.remove_sources``)
# only *after* the delete transaction commits. No ORM delete event is used: a
# DB-level cascade delete (experiment → imported_source_file) does not fire
# per-row events, and an ``after_delete`` on flush would remove bytes before the
# transaction is guaranteed to succeed.


# ============================================================================
# Measurement correction history
# ============================================================================
# Append-only, traceable record of every researcher-applied correction: the
# measurement, the affected field/operation, the previous and resulting value,
# the scientific reason, the authenticated actor and the timestamp. Original
# source bytes and hashes never change; the authoritative effective value stays
# on the measurement row itself.
class MeasurementCorrectionBase(SQLModel):
    measurement_id: uuid.UUID = Field(
        foreign_key="measurementfile.id", nullable=False, ondelete="CASCADE", index=True
    )
    field: str = Field(max_length=50)
    operation: str = Field(max_length=50)
    previous_value: str | None = None
    new_value: str | None = None
    reason: str = Field(max_length=500)
    actor_email: str = Field(max_length=255)
    request_id: str | None = Field(default=None, max_length=100, index=True)


class MeasurementCorrection(MeasurementCorrectionBase, table=True):
    __tablename__ = "measurement_correction"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    created_at: datetime | None = Field(  # type: ignore[call-overload]  # SQLModel omits type instances.
        default_factory=get_datetime_utc,
        sa_type=DateTime(timezone=True),
    )


class MeasurementCorrectionPublic(MeasurementCorrectionBase):
    id: uuid.UUID
    created_at: datetime | None = None


# ============================================================================
# NOMAD Upload Log
# ============================================================================
# Central audit log of every NOMAD upload attempt. Deliberately NOT linked to
# User/Experiment via cascade relationships: the log must survive deletion of
# either, so the owning identifiers are denormalized (user_email is authoritative).
# Failed / not-yet-succeeded uploads keep their file archive stashed on disk
# (archive_stash_path) until they succeed or the one-week TTL sweeps them.
class NomadUploadLogBase(SQLModel):
    user_id: uuid.UUID | None = Field(default=None, index=True)
    user_email: str = Field(max_length=255, index=True)
    experiment_id: uuid.UUID | None = Field(default=None, index=True)
    experiment_name: str = Field(default="", max_length=255)
    upload_id: str | None = Field(default=None, max_length=255, index=True)
    # PENDING | SUCCESS | FAILED | NOT_FOUND | ERROR
    status: str = Field(default="PENDING", max_length=50, index=True)
    nomad_process_status: str | None = Field(default=None, max_length=100)
    current_process: str | None = Field(default=None, max_length=100)
    last_status_message: str | None = Field(default=None)
    error_message: str | None = Field(default=None)
    entries_count: int | None = None
    processing_failed: int | None = None
    archive_stash_path: str | None = Field(default=None, max_length=1024)
    archive_size: int | None = None
    archive_expires_at: datetime | None = Field(  # type: ignore[call-overload]  # SQLModel omits type instances.
        default=None, sa_type=DateTime(timezone=True)
    )


class NomadUploadLog(NomadUploadLogBase, table=True):
    __tablename__ = "nomad_upload_log"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    # Full NOMAD errors/warnings arrays (maximum diagnostic info).
    errors: list[Any] | None = _jsonb_field()
    warnings: list[Any] | None = _jsonb_field()
    created_at: datetime | None = Field(  # type: ignore[call-overload]  # SQLModel omits type instances.
        default_factory=get_datetime_utc,
        sa_type=DateTime(timezone=True),
    )
    updated_at: datetime | None = Field(  # type: ignore[call-overload]  # SQLModel omits type instances.
        default_factory=get_datetime_utc,
        sa_type=DateTime(timezone=True),
    )


class NomadUploadLogPublic(NomadUploadLogBase):
    id: uuid.UUID
    errors: list[Any] | None = None
    warnings: list[Any] | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None
    # Derived: whether a stashed archive is still on disk and downloadable.
    archive_available: bool = False


class NomadUploadLogsPublic(SQLModel):
    data: list[NomadUploadLogPublic]
    count: int


# ============================================================================
# Trash (soft-delete)
# ============================================================================
# Soft-delete registry: a row here marks an entity id as "trashed" without
# touching the entity's own table, so existing cascade FKs stay valid and
# restore is just deleting the trash row. Permanent delete / TTL sweep call
# session.delete(entity) so cascades still clean up children. entity_id is
# deliberately NOT a foreign key — it spans several tables (mirrors the
# denormalised NomadUploadLog pattern).
TRASHABLE_TYPES = (
    "process",
    "experiment",
    "result",
    "analysis",
    "plane",
    "collection",
)


class TrashEntryBase(SQLModel):
    entity_type: str = Field(max_length=32, index=True)
    entity_id: uuid.UUID = Field(index=True)
    name: str = Field(default="", max_length=255)
    # Plane the entity was on when trashed — drives the restore plane-exception
    # prompt (a member restored off a trashed plane needs a new destination).
    original_plane_id: uuid.UUID | None = None
    # Collection the entity was in when trashed — used to re-attach the canvas
    # ref on restore (placement lives in the frontend collection-ref layer).
    original_collection_id: uuid.UUID | None = None
    # The originally-deleted (root) entity of this deletion batch. Every entry in
    # a downward closure points back to its root so the Trash page can list one
    # row per user action (the root) and summarise its descendants. The root's
    # own root_* equal its own (entity_type, entity_id).
    root_entity_type: str = Field(default="", max_length=32, index=True)
    root_entity_id: uuid.UUID | None = Field(default=None, index=True)


class TrashEntry(TrashEntryBase, table=True):
    __tablename__ = "trash_entry"
    __table_args__ = (UniqueConstraint("entity_type", "entity_id"),)
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    owner_id: uuid.UUID = Field(
        foreign_key="user.id", nullable=False, ondelete="CASCADE", index=True
    )
    deleted_at: datetime = Field(  # type: ignore[call-overload]  # SQLModel omits type instances.
        default_factory=get_datetime_utc,
        sa_type=DateTime(timezone=True),
        index=True,
    )


class TrashEntryPublic(TrashEntryBase):
    id: uuid.UUID
    deleted_at: datetime


class TrashRootPublic(TrashEntryPublic):
    """One row per user delete action (the root of a deletion batch). Carries a
    human summary of what the deletion contained so the Trash page can show only
    the top item plus a description of its contents."""

    # Descendant counts by entity_type, e.g. {"experiment": 2, "result": 3}.
    child_counts: dict[str, int] = Field(default_factory=dict)
    child_count: int = 0
    summary: str = ""


class TrashListPublic(SQLModel):
    data: list[TrashRootPublic]
    count: int


class TrashedRef(SQLModel):
    """One entity that a delete cascaded to."""

    entity_type: str
    entity_id: uuid.UUID


class TrashDeleteResult(TrashListPublic):
    """The refreshed root list plus the exact batch this call trashed, so the
    client can prune the same ids from its local arrays, canvas refs and
    selections without waiting for a reload."""

    trashed: list[TrashedRef] = Field(default_factory=list)


class TrashCreate(SQLModel):
    entity_type: str = Field(max_length=32)
    entity_id: uuid.UUID


class TrashRestore(SQLModel):
    entity_type: str = Field(max_length=32)
    entity_id: uuid.UUID
    # Where to put items whose original plane is gone. When absent, such items
    # are restored unplaced and the frontend is asked to pick a destination.
    destination_plane_id: uuid.UUID | None = None
    # Optional finer-grained target: drop loose restored entities straight into
    # this collection instead of a freshly created "Restored: …" one.
    destination_collection_id: uuid.UUID | None = None


class TrashRestoredItem(SQLModel):
    """A restored entity plus the placement the server re-attached it to."""

    entity_type: str
    entity_id: uuid.UUID
    plane_id: uuid.UUID | None = None
    collection_id: uuid.UUID | None = None
    original_plane_id: uuid.UUID | None = None
    original_collection_id: uuid.UUID | None = None
    # True when the server could not place the item at all (its original plane
    # is gone and no destination was supplied) — the frontend must ask the user
    # for a destination plane and restore again / place it.
    needs_placement: bool = False
    # True when the item landed on a freshly created collection parked on the
    # 0,0 sentinel cell: it is visible and correctly attached, but the frontend
    # should move that collection to a free grid cell (cosmetic).
    position_fixup: bool = False


class TrashRestoreResult(SQLModel):
    """What the restore re-attached, so the frontend can reload and (only for
    genuinely unplaceable items) prompt for a destination."""

    restored: list[TrashRestoredItem]


# ============================================================================
# Analysis
# ============================================================================
class AnalysisRefBase(SQLModel):
    kind: str = Field(max_length=50)
    entity_id: uuid.UUID


class AnalysisRefCreate(ClientIdCreate, AnalysisRefBase):
    pass


class AnalysisRef(AnalysisRefBase, table=True):
    __tablename__ = "analysis_ref"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    analysis_id: uuid.UUID = Field(
        foreign_key="analysis.id", nullable=False, ondelete="CASCADE"
    )
    analysis: Optional["Analysis"] = Relationship(back_populates="refs")


class AnalysisRefPublic(AnalysisRefBase):
    id: uuid.UUID


class AnalysisBase(SQLModel):
    name: str = Field(min_length=1, max_length=255)
    description: str | None = None
    is_meta: bool = False
    plane_id: uuid.UUID | None = Field(
        default=None, foreign_key="plane.id", ondelete="SET NULL"
    )
    collection_id: uuid.UUID | None = Field(
        default=None, foreign_key="data_collection.id", ondelete="SET NULL"
    )
    primary_result_id: uuid.UUID | None = Field(
        default=None, foreign_key="experimentresults.id", ondelete="SET NULL"
    )


class AnalysisCreate(ClientIdCreate, AnalysisBase):
    refs: list[AnalysisRefCreate] = []


class AnalysisUpdate(AnalysisBase):
    name: str | None = Field(default=None, min_length=1, max_length=255)  # type: ignore[assignment]  # Partial update permits None.


class Analysis(AnalysisBase, table=True):
    __tablename__ = "analysis"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    owner_id: uuid.UUID = Field(
        foreign_key="user.id", nullable=False, ondelete="CASCADE"
    )
    owner: User | None = Relationship(back_populates="analyses")
    created_at: datetime | None = Field(  # type: ignore[call-overload]  # SQLModel omits type instances.
        default_factory=get_datetime_utc, sa_type=DateTime(timezone=True)
    )
    frontend_data: dict[str, Any] | None = _jsonb_field()
    refs: list[AnalysisRef] = Relationship(
        back_populates="analysis", cascade_delete=True
    )


class AnalysisPublic(AnalysisBase):
    id: uuid.UUID
    owner_id: uuid.UUID
    created_at: datetime | None = None
    refs: list[AnalysisRefPublic] = []


class AnalysesPublic(SQLModel):
    data: list[AnalysisPublic]
    count: int


# ============================================================================
# User State (UI prefs only)
# ============================================================================
class UserState(SQLModel, table=True):
    __tablename__ = "userstate"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    owner_id: uuid.UUID = Field(
        foreign_key="user.id", nullable=False, ondelete="CASCADE", unique=True
    )
    data: dict[str, Any] = Field(
        default_factory=dict,
        sa_column=Column(JSONB, nullable=False, server_default="{}"),
    )
    updated_at: datetime | None = Field(  # type: ignore[call-overload]  # SQLModel omits type instances.
        default_factory=get_datetime_utc,
        sa_type=DateTime(timezone=True),
    )


class UiPrefsUpdate(SQLModel):
    model_config = {"extra": "forbid"}

    ui_prefs: dict[str, Any]


class UserStatePublic(SQLModel):
    data: dict[str, Any]
    updated_at: datetime | None = None


class BulkStateResponse(SQLModel):
    """Full application state for bulk loading."""

    materials: list[LabMaterialPublic]
    solutions: list[LabSolutionPublic]
    processes: list[ProcessPublic]
    experiments: list[ExperimentPublic]
    results: list[ExperimentResultsPublic]
    analyses: list[AnalysisPublic]
    planes: list[PlanePublic]
    folders: list[PlaneFolderPublic] = []


# ============================================================================
# Generic
# ============================================================================
class Message(SQLModel):
    message: str


class Token(SQLModel):
    access_token: str
    token_type: str = "bearer"


class TokenPayload(SQLModel):
    sub: str | None = None


class NewPassword(SQLModel):
    token: str
    new_password: str = Field(min_length=8, max_length=128)
