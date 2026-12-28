"""Unassigned Registration API — public create + staff search/claim/purge (CR-113 / #255)."""

from __future__ import annotations

from typing import Annotated

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    Header,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
    status,
)

from ...core.security import verify_external_secret
from ...core.staff_session import (
    StaffSession,
    require_registration_staff,
    require_shelter_scoped_staff,
    require_system_admin,
)
from ...infrastructure.gridfs import load_unassigned_photo, store_unassigned_photo
from .couch_birth import CouchBirthPort, get_couch_birth
from .schemas import (
    UnassignedKioskLookupRequest,
    UnassignedKioskLookupResponse,
    UnassignedKioskPrepareRequest,
    UnassignedKioskPrepareResponse,
    UnassignedKioskRevertRequest,
    UnassignedKioskRevertResponse,
    UnassignedMemberRowsResponse,
    UnassignedPhotoUploadResponse,
    UnassignedRegistrationClaimRequest,
    UnassignedRegistrationClaimResponse,
    UnassignedRegistrationCreateRequest,
    UnassignedRegistrationCreateResponse,
    UnassignedRegistrationDetailResponse,
    UnassignedRegistrationListResponse,
    UnassignedRegistrationReviewResponse,
    UnassignedRegistrationSearchResponse,
    UnassignedRegistrationStatsResponse,
    UnassignedRegistrationStatusResponse,
    UnassignedResidenceCountsResponse,
    UnassignedResidenceMatchRequest,
    UnassignedResidenceMatchResponse,
)
from .use_case import UnassignedRegistrationsUseCase

router = APIRouter(
    prefix="/public/v1/unassigned-registrations",
    tags=["Unassigned Registrations"],
)

staff_router = APIRouter(
    prefix="/staff/v1/unassigned-registrations",
    tags=["Unassigned Registrations (Staff)"],
)

_MAX_PHOTO_BYTES = 5 * 1024 * 1024


def get_unassigned_registrations_use_case(
    couch_birth: Annotated[CouchBirthPort, Depends(get_couch_birth)],
) -> UnassignedRegistrationsUseCase:
    return UnassignedRegistrationsUseCase(couch_birth=couch_birth)


@router.post(
    "/photos",
    response_model=UnassignedPhotoUploadResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_external_secret)],
)
async def upload_unassigned_photo(
    request: Request,
    response: Response,
    full: UploadFile = File(...),  # noqa: B008
    thumb: UploadFile | None = File(default=None),  # noqa: B008
    filename: str = Form(default="face.webp"),
    content_type: str = Form(default="image/webp"),
    width: int | None = Form(default=None),
    height: int | None = Form(default=None),
    original_size: int | None = Form(default=None),
    compressed_size: int | None = Form(default=None),
    thumbnail_size: int | None = Form(default=None),
) -> UnassignedPhotoUploadResponse:
    """Store a compressed face/pet photo in Mongo GridFS for later claim → Couch image (#255)."""
    response.headers["Cache-Control"] = "no-store"

    full_bytes = await full.read(_MAX_PHOTO_BYTES + 1)
    if not full_bytes:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={"error": "EMPTY_PHOTO"},
        )
    if len(full_bytes) > _MAX_PHOTO_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail={"error": "PHOTO_TOO_LARGE"},
        )

    thumb_bytes: bytes | None = None
    if thumb is not None:
        thumb_bytes = await thumb.read(_MAX_PHOTO_BYTES + 1)
        if len(thumb_bytes) > _MAX_PHOTO_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail={"error": "PHOTO_TOO_LARGE"},
            )

    mime = (content_type or full.content_type or "image/webp").strip() or "image/webp"
    stored = await store_unassigned_photo(
        full_bytes=full_bytes,
        thumb_bytes=thumb_bytes,
        filename=(filename or full.filename or "face.webp").strip() or "face.webp",
        content_type=mime,
        width=width,
        height=height,
        original_size=original_size,
        compressed_size=compressed_size,
        thumbnail_size=thumbnail_size,
    )
    return UnassignedPhotoUploadResponse(
        photo_id=stored.photo_id,
        content_type=stored.content_type,
        filename=stored.filename,
        width=stored.width,
        height=stored.height,
        original_size=stored.original_size,
        compressed_size=stored.compressed_size,
        thumbnail_size=stored.thumbnail_size,
    )


@router.post(
    "",
    response_model=UnassignedRegistrationCreateResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_external_secret)],
)
async def create_unassigned_registration(
    request: Request,
    response: Response,
    payload: UnassignedRegistrationCreateRequest,
    use_case: UnassignedRegistrationsUseCase = Depends(  # noqa: B008
        get_unassigned_registrations_use_case
    ),
) -> UnassignedRegistrationCreateResponse:
    """Public pre-registration without a shelter — writes Mongo only (FR-UR-01)."""
    response.headers["Cache-Control"] = "no-store"
    return await use_case.create(payload)


@router.post(
    "/residence-match",
    response_model=UnassignedResidenceMatchResponse,
    dependencies=[Depends(verify_external_secret)],
)
async def match_unassigned_residence(
    request: Request,
    response: Response,
    payload: UnassignedResidenceMatchRequest,
    use_case: UnassignedRegistrationsUseCase = Depends(  # noqa: B008
        get_unassigned_registrations_use_case
    ),
) -> UnassignedResidenceMatchResponse:
    """Service-to-service Residence match — ids + landmark/housing_type only (no member PII)."""
    response.headers["Cache-Control"] = "no-store"
    return await use_case.match_by_residence(payload)


@router.post(
    "/kiosk-lookup",
    response_model=UnassignedKioskLookupResponse,
    dependencies=[Depends(verify_external_secret)],
)
async def kiosk_lookup_unassigned_registration(
    response: Response,
    payload: UnassignedKioskLookupRequest,
    use_case: UnassignedRegistrationsUseCase = Depends(  # noqa: B008
        get_unassigned_registrations_use_case
    ),
) -> UnassignedKioskLookupResponse:
    """Service-to-service kiosk lookup — whole family of one registration, no contact PII."""
    response.headers["Cache-Control"] = "no-store"
    return await use_case.kiosk_lookup(payload)


@router.post(
    "/{registration_id}/kiosk-claim/prepare",
    response_model=UnassignedKioskPrepareResponse,
    dependencies=[Depends(verify_external_secret)],
)
async def kiosk_prepare_unassigned_claim(
    registration_id: str,
    response: Response,
    payload: UnassignedKioskPrepareRequest,
    use_case: UnassignedRegistrationsUseCase = Depends(  # noqa: B008
        get_unassigned_registrations_use_case
    ),
) -> UnassignedKioskPrepareResponse:
    """Kiosk claim step 1 — mark members claimed and return Couch docs for the BFF to write."""
    response.headers["Cache-Control"] = "no-store"
    return await use_case.kiosk_prepare(registration_id, payload)


@router.post(
    "/{registration_id}/kiosk-claim/revert",
    response_model=UnassignedKioskRevertResponse,
    dependencies=[Depends(verify_external_secret)],
)
async def kiosk_revert_unassigned_claim(
    registration_id: str,
    response: Response,
    payload: UnassignedKioskRevertRequest,
    use_case: UnassignedRegistrationsUseCase = Depends(  # noqa: B008
        get_unassigned_registrations_use_case
    ),
) -> UnassignedKioskRevertResponse:
    """Kiosk claim rollback — reopen members this kiosk marked when the Couch write failed."""
    response.headers["Cache-Control"] = "no-store"
    return await use_case.kiosk_revert(registration_id, payload)


@router.get(
    "/{registration_id}/status",
    response_model=UnassignedRegistrationStatusResponse,
    dependencies=[Depends(verify_external_secret)],
)
async def get_unassigned_registration_status(
    registration_id: str,
    request: Request,
    response: Response,
    use_case: UnassignedRegistrationsUseCase = Depends(  # noqa: B008
        get_unassigned_registrations_use_case
    ),
) -> UnassignedRegistrationStatusResponse:
    """Service-to-service ticket status (BFF sync) — status + counts only, no PII."""
    response.headers["Cache-Control"] = "no-store"
    return await use_case.get_status(registration_id)


@staff_router.get(
    "/search",
    response_model=UnassignedRegistrationSearchResponse,
)
async def search_unassigned_registrations(
    response: Response,
    q: str = Query(default="", description="Name, phone, or person id of an open member"),
    _session: StaffSession = Depends(require_shelter_scoped_staff),  # noqa: B008
    use_case: UnassignedRegistrationsUseCase = Depends(  # noqa: B008
        get_unassigned_registrations_use_case
    ),
) -> UnassignedRegistrationSearchResponse:
    """Staff online search of open Unassigned Registrations (FR-UR-02 / #245 / #251).

    Auth is shelter-scoped staff or SA (matches BFF) so Station 1 can federate
    anti-dupe for non-claim roles; claim remains ``require_registration_staff``.
    """
    response.headers["Cache-Control"] = "no-store"
    return await use_case.search(q)


@staff_router.get(
    "/stats",
    response_model=UnassignedRegistrationStatsResponse,
)
async def unassigned_registration_stats(
    response: Response,
    _session: StaffSession = Depends(require_system_admin),  # noqa: B008
    use_case: UnassignedRegistrationsUseCase = Depends(  # noqa: B008
        get_unassigned_registrations_use_case
    ),
) -> UnassignedRegistrationStatsResponse:
    """SA-only open-queue counts for system overview KPIs."""
    response.headers["Cache-Control"] = "no-store"
    return await use_case.stats()


@staff_router.get(
    "/members",
    response_model=UnassignedMemberRowsResponse,
)
async def list_unassigned_members(
    response: Response,
    q: str = Query(default=""),
    province: str | None = Query(default=None),
    district: str | None = Query(default=None),
    subdistrict: str | None = Query(default=None),
    household_id: str | None = Query(default=None),
    country: str | None = Query(default=None),
    birth_year_from: int | None = Query(default=None),
    birth_year_to: int | None = Query(default=None),
    include_missing_birth_year: bool = Query(default=False),
    # High ceiling: merged with sheltered people, a deep page needs every row above it.
    limit: int = Query(default=20, ge=1, le=100_000),
    offset: int = Query(default=0, ge=0),
    _session: StaffSession = Depends(require_system_admin),  # noqa: B008
    use_case: UnassignedRegistrationsUseCase = Depends(  # noqa: B008
        get_unassigned_registrations_use_case
    ),
) -> UnassignedMemberRowsResponse:
    """SA-only page of open members for the system overview list."""
    response.headers["Cache-Control"] = "no-store"
    return await use_case.list_open_members(
        q=q,
        province=province,
        district=district,
        subdistrict=subdistrict,
        household_id=household_id,
        country=country,
        birth_year_from=birth_year_from,
        birth_year_to=birth_year_to,
        include_missing_birth_year=include_missing_birth_year,
        limit=limit,
        offset=offset,
    )


@staff_router.get(
    "/residence-counts",
    response_model=UnassignedResidenceCountsResponse,
)
async def count_unassigned_by_residence(
    response: Response,
    q: str = Query(default=""),
    province: str | None = Query(default=None),
    district: str | None = Query(default=None),
    subdistrict: str | None = Query(default=None),
    _session: StaffSession = Depends(require_system_admin),  # noqa: B008
    use_case: UnassignedRegistrationsUseCase = Depends(  # noqa: B008
        get_unassigned_registrations_use_case
    ),
) -> UnassignedResidenceCountsResponse:
    """SA-only open members per residence area for the system overview table."""
    response.headers["Cache-Control"] = "no-store"
    return await use_case.count_by_residence(
        q=q, province=province, district=district, subdistrict=subdistrict
    )


@staff_router.get(
    "",
    response_model=UnassignedRegistrationListResponse,
)
async def list_unassigned_registrations(
    response: Response,
    q: str = Query(default=""),
    province: str | None = Query(default=None),
    district: str | None = Query(default=None),
    subdistrict: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _session: StaffSession = Depends(require_system_admin),  # noqa: B008
    use_case: UnassignedRegistrationsUseCase = Depends(  # noqa: B008
        get_unassigned_registrations_use_case
    ),
) -> UnassignedRegistrationListResponse:
    """SA-only paginated open Unassigned Registrations (system overview PII)."""
    response.headers["Cache-Control"] = "no-store"
    return await use_case.list_open(
        q=q,
        province=province,
        district=district,
        subdistrict=subdistrict,
        limit=limit,
        offset=offset,
    )


@staff_router.get(
    "/photos/{photo_id}",
)
async def get_unassigned_registration_photo(
    photo_id: str,
    response: Response,
    _session: StaffSession = Depends(require_registration_staff),  # noqa: B008
    use_case: UnassignedRegistrationsUseCase = Depends(  # noqa: B008
        get_unassigned_registrations_use_case
    ),
) -> Response:
    """Staff-only photo read (CR-140 addendum) — only if still referenced by an open row."""
    response.headers["Cache-Control"] = "private, no-store"
    normalized_ref = await use_case.find_open_photo_reference(photo_id)
    if normalized_ref is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "NOT_FOUND", "message": "Photo not found"}},
        )
    loaded = await load_unassigned_photo(normalized_ref)
    if loaded is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "NOT_FOUND", "message": "Photo not found"}},
        )
    return Response(
        content=loaded.full_bytes,
        media_type=loaded.content_type,
        headers={"Cache-Control": "private, no-store"},
    )


@staff_router.get(
    "/{registration_id}/review",
    response_model=UnassignedRegistrationReviewResponse,
)
async def review_unassigned_registration(
    registration_id: str,
    response: Response,
    _session: StaffSession = Depends(require_registration_staff),  # noqa: B008
    use_case: UnassignedRegistrationsUseCase = Depends(  # noqa: B008
        get_unassigned_registrations_use_case
    ),
) -> UnassignedRegistrationReviewResponse:
    """Read-only pre-claim review (CR-140 addendum) — open rows only, writes nothing."""
    response.headers["Cache-Control"] = "no-store"
    return await use_case.get_review(registration_id)


@staff_router.get(
    "/{registration_id}",
    response_model=UnassignedRegistrationDetailResponse,
)
async def get_unassigned_registration(
    registration_id: str,
    response: Response,
    _session: StaffSession = Depends(require_system_admin),  # noqa: B008
    use_case: UnassignedRegistrationsUseCase = Depends(  # noqa: B008
        get_unassigned_registrations_use_case
    ),
) -> UnassignedRegistrationDetailResponse:
    """SA-only Unassigned Registration detail (read-only profile)."""
    response.headers["Cache-Control"] = "no-store"
    return await use_case.get_detail(registration_id)


@staff_router.post(
    "/{registration_id}/claim",
    response_model=UnassignedRegistrationClaimResponse,
)
async def claim_unassigned_registration(
    registration_id: str,
    payload: UnassignedRegistrationClaimRequest,
    request: Request,
    response: Response,
    session: StaffSession = Depends(require_registration_staff),  # noqa: B008
    use_case: UnassignedRegistrationsUseCase = Depends(  # noqa: B008
        get_unassigned_registrations_use_case
    ),
    cookie: Annotated[str | None, Header(alias="Cookie")] = None,
) -> UnassignedRegistrationClaimResponse:
    """Claim open members into this shelter — Couch birth at pre_registered (#247)."""
    response.headers["Cache-Control"] = "no-store"
    cookie_header = cookie or request.headers.get("cookie")
    return await use_case.claim(
        registration_id,
        payload,
        session,
        cookie_header=cookie_header,
    )


@staff_router.delete(
    "/{registration_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_unassigned_registration(
    registration_id: str,
    response: Response,
    _session: StaffSession = Depends(require_system_admin),  # noqa: B008
    use_case: UnassignedRegistrationsUseCase = Depends(  # noqa: B008
        get_unassigned_registrations_use_case
    ),
) -> None:
    """system_admin hard-delete of a central-queue document (FR-UR-04 / #246)."""
    response.headers["Cache-Control"] = "no-store"
    await use_case.hard_delete(registration_id)
