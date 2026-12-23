"""what an official building is for

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-23 14:20:00
"""
import sqlalchemy as sa
from alembic import op

revision = '0006'
down_revision = '0005'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('official_buildings', sa.Column('function', sa.String(length=12), nullable=True))
    # The buildings read so far lack it. Their tiles count as out of date: the next visitor sees them as they are and triggers a new download.
    op.execute("UPDATE building_tiles SET requested_at = requested_at - interval '400 days' WHERE status = 'done'")


def downgrade() -> None:
    op.drop_column('official_buildings', 'function')
