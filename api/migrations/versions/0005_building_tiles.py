"""map tiles of the state surveys, fetched on demand

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-22 21:20:00
"""
import sqlalchemy as sa
from alembic import op

revision = '0005'
down_revision = '0004'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('building_tiles',
    sa.Column('id', sa.String(length=11), nullable=False),
    sa.Column('status', sa.String(length=10), nullable=False),
    sa.Column('requested_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('loaded_at', sa.DateTime(timezone=True), nullable=True),
    sa.PrimaryKeyConstraint('id')
    )
    # Until now there were two extracts, both downloaded on 22 December 2026: Bonn (1 km tiles) and Heidelberg (2 km, odd east, even north).
    # A building on the edge of an extract may have its middle just outside.
    op.add_column('official_buildings', sa.Column('tile_id', sa.String(length=11), nullable=True))
    op.execute("""
        UPDATE official_buildings SET tile_id = CASE region
            WHEN 'bonn' THEN concat('NW-', least(greatest(floor(x / 1000), 358), 372), '-', least(greatest(floor(y / 1000), 5612), 5627))
            ELSE concat('BW-', least(greatest(2 * floor((x / 1000 - 1) / 2) + 1, 471), 485), '-', least(greatest(2 * floor(y / 2000), 5466), 5480))
        END
    """)
    op.execute("""
        INSERT INTO building_tiles (id, status, requested_at, loaded_at)
        SELECT DISTINCT tile_id, 'done', timestamptz '2026-12-22 06:00+00', timestamptz '2026-12-22 06:00+00' FROM official_buildings
    """)
    op.alter_column('official_buildings', 'tile_id', nullable=False)
    op.create_foreign_key(op.f('official_buildings_tile_id_fkey'), 'official_buildings', 'building_tiles', ['tile_id'], ['id'])
    op.create_index(op.f('ix_official_buildings_tile_id'), 'official_buildings', ['tile_id'], unique=False)
    op.drop_column('official_buildings', 'region')


def downgrade() -> None:
    op.add_column('official_buildings', sa.Column('region', sa.String(length=20), nullable=True))
    op.execute("DELETE FROM official_buildings WHERE tile_id LIKE 'NI-%'")
    op.execute("UPDATE official_buildings SET region = CASE left(tile_id, 2) WHEN 'NW' THEN 'bonn' ELSE 'heidelberg' END")
    op.alter_column('official_buildings', 'region', nullable=False)
    op.drop_index(op.f('ix_official_buildings_tile_id'), table_name='official_buildings')
    op.drop_constraint(op.f('official_buildings_tile_id_fkey'), 'official_buildings', type_='foreignkey')
    op.drop_column('official_buildings', 'tile_id')
    op.drop_table('building_tiles')
