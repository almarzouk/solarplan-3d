"""mark made-up people, and refuse to delete contracts

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-22 11:30:00
"""
import sqlalchemy as sa
from alembic import op

revision = '0004'
down_revision = '0003'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('users', sa.Column('is_seed', sa.Boolean(), server_default=sa.false(), nullable=False))
    op.alter_column('users', 'is_seed', server_default=None)
    # A quote that was accepted is a contract. The operator can still remove one on purpose: SET LOCAL app.purge = 'on'.
    op.execute("""
        CREATE TRIGGER contract BEFORE DELETE ON quotes FOR EACH ROW
        WHEN (OLD.decided_at IS NOT NULL AND OLD.status IN ('accepted', 'replaced') AND current_setting('app.purge', true) IS DISTINCT FROM 'on')
        EXECUTE FUNCTION refuse_change()
    """)


def downgrade() -> None:
    op.execute('DROP TRIGGER contract ON quotes')
    op.drop_column('users', 'is_seed')
