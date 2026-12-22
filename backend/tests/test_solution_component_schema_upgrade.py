"""WO-FIX-02: exercise the real startup path on disposable PostgreSQL databases.

Run only with the suite configured for an isolated PostgreSQL server. Each case
creates its own uniquely named database there; no development database is used.
Only the two composition metadata columns are removed to represent the older
schema. This is not a replay of the divergent historical Alembic chain.
"""

import uuid
from collections.abc import Generator

import pytest
from sqlalchemy import Float, String, inspect, text
from sqlalchemy.engine import Engine
from sqlmodel import Session, SQLModel, create_engine, select

from app import initial_data
from app.core import db as db_module
from app.models import (
    Experiment,
    LabMaterial,
    LabSolution,
    Process,
    ProcessSolutionRecipe,
    ProcessStep,
    RecipeSolute,
    RecipeSolvent,
    SolutionComponent,
    User,
)
from app.services import chemicals_materialization
from app.services.nomad import create_nomad_metadata_yaml


@pytest.fixture
def schema_engine(monkeypatch: pytest.MonkeyPatch) -> Generator[Engine, None, None]:
    database = f"fix02_{uuid.uuid4().hex}"
    admin = create_engine(
        db_module.engine.url.set(database="postgres"), isolation_level="AUTOCOMMIT"
    )
    with admin.connect() as conn:
        conn.execute(text(f'CREATE DATABASE "{database}"'))
    temporary = create_engine(db_module.engine.url.set(database=database))
    # initial_data imports the engine by value; patch both entry points so the
    # same production startup code and all its sessions use this disposable DB.
    monkeypatch.setattr(db_module, "engine", temporary)
    monkeypatch.setattr(initial_data, "engine", temporary)
    try:
        yield temporary
    finally:
        temporary.dispose()
        with admin.connect() as conn:
            conn.execute(text(f'DROP DATABASE "{database}"'))
        admin.dispose()


def _column_contract(engine: Engine) -> None:
    columns = {c["name"]: c for c in inspect(engine).get_columns("solutioncomponent")}
    assert isinstance(columns["role"]["type"], String)
    assert columns["role"]["type"].length == 20
    assert isinstance(columns["amount_relative"]["type"], Float)
    for name in ("role", "amount_relative"):
        assert columns[name]["nullable"] is True
        assert columns[name]["default"] is None
        assert all(
            name not in index["column_names"]
            for index in inspect(engine).get_indexes("solutioncomponent")
        )


@pytest.mark.parametrize(
    "state", ["fresh", "legacy", "role_only", "relative_only", "current"]
)
def test_startup_preserves_components_and_supports_crud(
    schema_engine: Engine, state: str
) -> None:
    if state == "fresh":
        # No tables exist: exercise initial_data.init -> init_db -> create_all.
        assert inspect(schema_engine).get_table_names() == []
        initial_data.init()
    else:
        SQLModel.metadata.create_all(schema_engine)

    with Session(schema_engine) as session:
        owner = User(email="schema-owner@example.com")
        session.add(owner)
        session.flush()
        solution = LabSolution(name="Original solution", owner_id=owner.id)
        stock = LabSolution(name="Original stock", owner_id=owner.id)
        material = LabMaterial(name="Original solvent", owner_id=owner.id)
        session.add_all([solution, stock, material])
        session.flush()
        components = [
            SolutionComponent(
                solution_id=solution.id,
                material_id=material.id,
                amount=1.6,
                unit="ml",
                role="solvent",
                amount_relative=4.0,
            ),
            SolutionComponent(
                solution_id=solution.id,
                solution_ref_id=stock.id,
                amount=0.5,
                unit="ml",
                role="stock",
                amount_relative=0.25,
            ),
        ]
        session.add_all(components)
        session.commit()
        owner_id, solution_id, stock_id, material_id = (
            owner.id,
            solution.id,
            stock.id,
            material.id,
        )
        component_ids = [component.id for component in components]

    missing = {
        "fresh": (),
        "legacy": ("role", "amount_relative"),
        "role_only": ("amount_relative",),
        "relative_only": ("role",),
        "current": (),
    }[state]
    with schema_engine.begin() as conn:
        for column in missing:
            conn.execute(text(f"ALTER TABLE solutioncomponent DROP COLUMN {column}"))
        before = (
            conn.execute(text("SELECT * FROM solutioncomponent ORDER BY id"))
            .mappings()
            .all()
        )
    inspector = inspect(schema_engine)
    foreign_keys = inspector.get_foreign_keys("solutioncomponent")
    primary_key = inspector.get_pk_constraint("solutioncomponent")

    # Repeated real startup must complete partial upgrades and never overwrite
    # either the legacy columns or metadata that was already present.
    for _ in range(2):
        initial_data.init()
        _column_contract(schema_engine)
        with schema_engine.connect() as conn:
            after = (
                conn.execute(text("SELECT * FROM solutioncomponent ORDER BY id"))
                .mappings()
                .all()
            )
        assert len(after) == len(before) == 2
        for old, new in zip(before, after, strict=True):
            assert {key: new[key] for key in old} == dict(old)
            for column in missing:
                assert new[column] is None  # Unknown, never inferred/backfilled.
        assert (
            inspect(schema_engine).get_foreign_keys("solutioncomponent") == foreign_keys
        )
        assert (
            inspect(schema_engine).get_pk_constraint("solutioncomponent") == primary_key
        )

    with Session(schema_engine) as session:
        stored = [session.get(SolutionComponent, cid) for cid in component_ids]
        assert all(row is not None and row.solution_id == solution_id for row in stored)
        assert stored[0].material_id == material_id
        assert stored[1].solution_ref_id == stock_id
        assert stored[0].solution.owner_id == owner_id
        assert session.get(LabSolution, stock_id).name == "Original stock"
        assert session.get(LabMaterial, material_id).name == "Original solvent"
        created = SolutionComponent(
            solution_id=solution_id,
            material_id=material_id,
            amount=10,
            unit="mg",
            role="solute",
            amount_relative=0.5,
        )
        session.add(created)
        session.commit()
        created_id = created.id

    with Session(schema_engine) as session:
        created = session.get(SolutionComponent, created_id)
        assert created.role == "solute"
        assert created.amount_relative == 0.5
        created.role = "commercial"
        created.amount_relative = 0.75
        created.amount = 20
        session.add(created)
        session.commit()
    initial_data.init()
    with Session(schema_engine) as session:
        created = session.get(SolutionComponent, created_id)
        assert (created.role, created.amount_relative, created.amount) == (
            "commercial",
            0.75,
            20,
        )
        assert created.solution_id == solution_id
        assert len(session.exec(select(SolutionComponent)).all()) == 3


def test_materialization_and_nomad_after_legacy_upgrade(
    schema_engine: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    SQLModel.metadata.create_all(schema_engine)
    # This integration is local: no PubChem or NOMAD server is contacted.
    monkeypatch.setattr(
        chemicals_materialization, "enrich_materials", lambda *a, **k: 0
    )
    with Session(schema_engine) as session:
        owner = User(email="recipe-owner@example.com")
        session.add(owner)
        session.flush()
        process = Process(name="Preserved formulation", owner_id=owner.id)
        session.add(process)
        session.flush()
        recipe = ProcessSolutionRecipe(
            process_id=process.id, name="Upgrade recipe", total_solvent_volume_ml="1"
        )
        session.add(recipe)
        session.flush()
        solvent = RecipeSolvent(recipe_id=recipe.id, name="S", volume_ratio=4)
        other = RecipeSolvent(recipe_id=recipe.id, name="T", volume_ratio=1)
        solute = RecipeSolute(recipe_id=recipe.id, name="X", amount="100", unit="mg")
        step = ProcessStep(
            process_id=process.id,
            stage_index=0,
            step_index=0,
            name="Coating",
            step_category="deposition",
            chem_recipe_id=recipe.id,
        )
        session.add_all([solvent, other, solute, step])
        session.flush()
        experiment = Experiment(
            name="Upgrade experiment",
            owner_id=owner.id,
            process_id=process.id,
            chemicals_prep={
                "materialOverrides": {
                    f"ingredient:{recipe.id}:{ingredient.id}": {
                        "inventoryLabel": ingredient.name
                    }
                    for ingredient in (solvent, other, solute)
                },
                "solutionBatches": {
                    f"recipe:{recipe.id}": {
                        "mode": "make",
                        "totalVolumeMl": "2",
                        "vialLabel": "UPGRADE-BATCH",
                    }
                },
            },
        )
        session.add(experiment)
        session.commit()
        experiment_id, recipe_id, solute_id = experiment.id, recipe.id, solute.id
    with schema_engine.begin() as conn:
        conn.execute(text("ALTER TABLE solutioncomponent DROP COLUMN role"))
        conn.execute(text("ALTER TABLE solutioncomponent DROP COLUMN amount_relative"))
    initial_data.init()
    with Session(schema_engine) as session:
        experiment = session.get(Experiment, experiment_id)
        report = chemicals_materialization.materialize_experiment_chemicals(
            session, experiment
        )
        assert report.solutions_created == 1
        session.commit()
        rows = session.exec(select(SolutionComponent)).all()
        solvents = [row for row in rows if row.role == "solvent"]
        assert sorted((row.amount, row.amount_relative) for row in solvents) == [
            (0.4, 1.0),
            (1.6, 4.0),
        ]
        assert [
            (row.amount, row.unit, row.amount_relative)
            for row in rows
            if row.role == "solute"
        ] == [(200, "mg", None)]
        assert (
            session.get(ProcessSolutionRecipe, recipe_id).total_solvent_volume_ml == "1"
        )
        assert session.get(RecipeSolute, solute_id).amount == "100"
        archives = create_nomad_metadata_yaml(
            str(experiment_id), "Schema tester", session=session
        )
        solution = next(
            archive["data"]
            for archive in archives.values()
            if archive["data"].get("lab_id") == "UPGRADE-BATCH"
        )
        assert solution["solvent_ratio"] == "4:1"
        assert [row["amount_relative"] for row in solution["solvent"]] == [4.0, 1.0]
        assert solution["solute"][0]["chemical_mass"] == 200
