! GoldenBandCDCL_Gloat252 — Pure-Integer Modern Fortran 2018 SAT Solver Engine
! Zero IEEE floating-point types or intrinsics anywhere in this source file.
! Implements 1-UIP CDCL with 2-watched literals, bit-exact PHI_PLUS_SUB252
! base-phi Gaussian-log EVSIDS, binary max-heap, LBD clause database reduction,
! nested Fibonacci sub-band UNSAT prefix pruning, Luby restarts, and assumptions.

module golden_band_cdcl_mod
  use, intrinsic :: iso_fortran_env, only: int8, int32, int64
  use, intrinsic :: iso_c_binding, only: c_int, c_size_t, c_ptrdiff_t, c_ptr, c_loc
  implicit none
  private

  public :: init_phi_plus_lut
  public :: solve_band_cdcl_f90
  public :: c_read_exact
  public :: c_write_exact

  integer(int32), parameter, public :: MAGIC_HEADER = 15972584_int32
  integer(int32), parameter, public :: STATUS_UNKNOWN = 0_int32
  integer(int32), parameter, public :: STATUS_SAT     = 1_int32
  integer(int32), parameter, public :: STATUS_UNSAT   = 2_int32

  integer(int32), parameter :: GLOAT_LOG_NEG_INF = -100000000_int32
  integer(int32), parameter :: PHI_PLUS_LEN = 2560_int32
  integer(int32), save :: phi_plus_sub252(0:PHI_PLUS_LEN - 1)
  logical, save :: lut_initialized = .false.

  integer(int32), parameter :: FIB_BANDS(15) = [ &
    8_int32, 13_int32, 21_int32, 34_int32, 55_int32, &
    89_int32, 144_int32, 233_int32, 377_int32, 610_int32, &
    987_int32, 1597_int32, 2584_int32, 4181_int32, 6765_int32 ]

  ! Exact run-length table unpacking values 363 down to 4 across 2560 sub252 indices
  integer(int32), parameter :: PHI_PLUS_RUNS(360) = [ &
    1, 2, 2, 2, 3, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, &
    2, 2, 2, 3, 2, 2, 2, 2, 2, 2, 2, 2, 3, 2, 2, 2, 2, 2, 3, 2, &
    2, 2, 2, 2, 3, 2, 2, 2, 2, 3, 2, 2, 2, 3, 2, 2, 2, 3, 2, 2, &
    2, 3, 2, 2, 3, 2, 2, 2, 3, 2, 2, 3, 2, 2, 3, 2, 3, 2, 2, 3, &
    2, 3, 2, 2, 3, 2, 3, 2, 3, 2, 2, 3, 2, 3, 2, 3, 2, 3, 2, 3, &
    2, 3, 3, 2, 3, 2, 3, 2, 3, 3, 2, 3, 2, 3, 3, 2, 3, 3, 2, 3, &
    3, 2, 3, 3, 3, 2, 3, 3, 3, 2, 3, 3, 3, 3, 2, 3, 3, 3, 3, 3, &
    3, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, &
    4, 3, 3, 3, 3, 3, 3, 4, 3, 3, 3, 4, 3, 3, 4, 3, 3, 4, 3, 3, &
    4, 3, 3, 4, 3, 4, 3, 4, 3, 4, 3, 4, 4, 3, 4, 3, 4, 4, 3, 4, &
    4, 4, 3, 4, 4, 4, 4, 4, 4, 4, 3, 4, 4, 4, 4, 5, 4, 4, 4, 4, &
    4, 4, 5, 4, 4, 5, 4, 4, 5, 4, 5, 4, 5, 4, 5, 4, 5, 5, 4, 5, &
    5, 5, 4, 5, 5, 5, 5, 5, 5, 5, 6, 5, 5, 5, 6, 5, 5, 6, 5, 6, &
    6, 5, 6, 6, 5, 6, 6, 6, 6, 6, 6, 7, 6, 6, 7, 6, 7, 6, 7, 7, &
    6, 7, 7, 7, 8, 7, 7, 8, 7, 8, 7, 8, 8, 8, 8, 8, 9, 8, 9, 8, &
    9, 9, 9, 9, 10, 9, 10, 10, 10, 10, 11, 10, 11, 11, 11, 11, 12, 12, 12, 13, &
    12, 13, 14, 13, 14, 14, 15, 15, 16, 15, 17, 17, 17, 18, 19, 19, 20, 20, 22, 22, &
    23, 25, 25, 27, 28, 29, 32, 33, 36, 37, 41, 44, 49, 53, 58, 66, 76, 88, 105, 71 ]

  interface
    function posix_read(fd, buf, cnt) bind(C, name="read") result(nread)
      import :: c_int, c_ptr, c_size_t, c_ptrdiff_t
      integer(c_int), value :: fd
      type(c_ptr), value :: buf
      integer(c_size_t), value :: cnt
      integer(c_ptrdiff_t) :: nread
    end function posix_read

    function posix_write(fd, buf, cnt) bind(C, name="write") result(nwritten)
      import :: c_int, c_ptr, c_size_t, c_ptrdiff_t
      integer(c_int), value :: fd
      type(c_ptr), value :: buf
      integer(c_size_t), value :: cnt
      integer(c_ptrdiff_t) :: nwritten
    end function posix_write
  end interface

contains

  subroutine init_phi_plus_lut()
    integer(int32) :: i, j, idx, val
    if (lut_initialized) return
    idx = 0
    val = 363_int32
    do i = 1, 360
      do j = 1, PHI_PLUS_RUNS(i)
        if (idx < PHI_PLUS_LEN) then
          phi_plus_sub252(idx) = val
          idx = idx + 1
        end if
      end do
      val = val - 1
    end do
    do while (idx < PHI_PLUS_LEN)
      phi_plus_sub252(idx) = 0_int32
      idx = idx + 1
    end do
    lut_initialized = .true.
  end subroutine init_phi_plus_lut

  pure function gloat_log_add_sub252(a, b) result(res)
    integer(int32), intent(in) :: a, b
    integer(int32) :: res, hi, lo, diff
    if (a <= GLOAT_LOG_NEG_INF) then
      res = b
      return
    end if
    if (b <= GLOAT_LOG_NEG_INF) then
      res = a
      return
    end if
    if (a >= b) then
      hi = a
      lo = b
    else
      hi = b
      lo = a
    end if
    diff = hi - lo
    if (diff >= PHI_PLUS_LEN) then
      res = hi
    else
      res = hi + phi_plus_sub252(diff)
    end if
  end function gloat_log_add_sub252

  pure function lit_to_idx(lit) result(idx)
    integer(int32), intent(in) :: lit
    integer(int32) :: idx
    if (lit > 0) then
      idx = ishft(lit, 1)
    else
      idx = ior(ishft(-lit, 1), 1_int32)
    end if
  end function lit_to_idx

  pure function luby_seq(idx_in) result(val)
    integer(int32), intent(in) :: idx_in
    integer(int32) :: val, x, size_k, seq_k
    x = max(0_int32, idx_in)
    size_k = 1
    seq_k = 0
    do while (size_k < x + 1)
      seq_k = seq_k + 1
      size_k = ishft(size_k, 1) + 1
    end do
    do while (size_k - 1 /= x)
      size_k = ishft(size_k - 1, -1)
      seq_k = seq_k - 1
      x = mod(x, size_k)
    end do
    val = ishft(1_int32, seq_k)
  end function luby_seq

  subroutine next_rng_u32(state, rnd_out)
    integer(int64), intent(inout) :: state
    integer(int64), intent(out) :: rnd_out
    integer(int64) :: mixed
    integer(int64), parameter :: MASK32 = int(z'FFFFFFFF', int64)
    state = iand(state + int(z'6D2B79F5', int64), MASK32)
    rnd_out = ieor(state, ishft(state, -15))
    rnd_out = iand(rnd_out * ior(state, 1_int64), MASK32)
    mixed = iand(ieor(rnd_out, ishft(rnd_out, -7)) * ior(rnd_out, 61_int64), MASK32)
    rnd_out = iand(ieor(rnd_out, iand(rnd_out + mixed, MASK32)), MASK32)
    rnd_out = iand(ieor(rnd_out, ishft(rnd_out, -14)), MASK32)
  end subroutine next_rng_u32

  function c_read_exact(fd, arr, n_words) result(ok)
    integer(c_int), intent(in) :: fd
    integer(int32), target, intent(out) :: arr(*)
    integer(int32), intent(in) :: n_words
    logical :: ok
    integer(c_size_t) :: total_bytes, done_bytes
    integer(c_ptrdiff_t) :: got
    integer(int8), pointer :: byte_view(:) => null()
    type(c_ptr) :: base_ptr
    integer(int8), target :: dummy_byte

    if (n_words <= 0) then
      ok = .true.
      return
    end if
    total_bytes = int(n_words, c_size_t) * 4_c_size_t
    done_bytes = 0_c_size_t
    base_ptr = c_loc(arr(1))
    call c_f_pointer_bytes(base_ptr, byte_view, total_bytes)
    do while (done_bytes < total_bytes)
      got = posix_read(fd, c_loc(byte_view(done_bytes + 1_c_size_t)), total_bytes - done_bytes)
      if (got <= 0_c_ptrdiff_t) then
        ok = .false.
        return
      end if
      done_bytes = done_bytes + int(got, c_size_t)
    end do
    if (.false.) dummy_byte = 0
    ok = .true.
  end function c_read_exact

  function c_write_exact(fd, arr, n_words) result(ok)
    integer(c_int), intent(in) :: fd
    integer(int32), target, intent(in) :: arr(*)
    integer(int32), intent(in) :: n_words
    logical :: ok
    integer(c_size_t) :: total_bytes, done_bytes
    integer(c_ptrdiff_t) :: put
    integer(int8), pointer :: byte_view(:) => null()
    type(c_ptr) :: base_ptr

    if (n_words <= 0) then
      ok = .true.
      return
    end if
    total_bytes = int(n_words, c_size_t) * 4_c_size_t
    done_bytes = 0_c_size_t
    base_ptr = c_loc(arr(1))
    call c_f_pointer_bytes(base_ptr, byte_view, total_bytes)
    do while (done_bytes < total_bytes)
      put = posix_write(fd, c_loc(byte_view(done_bytes + 1_c_size_t)), total_bytes - done_bytes)
      if (put <= 0_c_ptrdiff_t) then
        ok = .false.
        return
      end if
      done_bytes = done_bytes + int(put, c_size_t)
    end do
    ok = .true.
  end function c_write_exact

  subroutine c_f_pointer_bytes(cptr, fptr, nbytes)
    use, intrinsic :: iso_c_binding, only: c_f_pointer
    use, intrinsic :: iso_fortran_env, only: int8
    type(c_ptr), intent(in) :: cptr
    integer(c_size_t), intent(in) :: nbytes
    integer(int8), pointer, intent(out) :: fptr(:)
    call c_f_pointer(cptr, fptr, [nbytes])
  end subroutine c_f_pointer_bytes

  subroutine run_cdcl_core( &
      num_vars, num_in_clauses, clause_lens_in, flat_lits_in, &
      has_init_phase, init_phase, num_assumps, assumps, &
      max_conflicts, max_wall_ms, seed_in, &
      status_out, assignment_out, conflicts_out, props_out, deleted_out, int_ops_out)

    integer(int32), intent(in) :: num_vars, num_in_clauses
    integer(int32), intent(in) :: clause_lens_in(*), flat_lits_in(*)
    logical, intent(in) :: has_init_phase
    integer(int32), intent(in) :: init_phase(*)
    integer(int32), intent(in) :: num_assumps, assumps(*)
    integer(int32), intent(in) :: max_conflicts, max_wall_ms, seed_in

    integer(int32), intent(out) :: status_out
    integer(int32), intent(out) :: assignment_out(*)
    integer(int32), intent(out) :: conflicts_out, props_out, deleted_out
    integer(int64), intent(out) :: int_ops_out

    integer(int32), allocatable :: arena(:), c_start(:), c_len(:), c_lbd(:), c_del(:), c_orig(:), c_pos(:)
    integer(int32), allocatable :: bin_head(:), bin_other(:), bin_cid(:), bin_next(:)
    integer(int32), allocatable :: w_head(:), w_clause(:), w_blocker(:), w_next(:), w_free(:)
    integer(int32), allocatable :: vals(:), lvl(:), rsn(:), phase_save(:), act(:)
    integer(int32), allocatable :: trail(:), trail_lim(:)
    integer(int32), allocatable :: heap(:), heap_pos(:)
    integer(int32), allocatable :: seen(:), lbd_seen(:), learnt_buf(:), tmp_clause(:)
    integer(int32), allocatable :: cand_idx(:)

    integer(int32) :: arena_cap, arena_top, clause_cap, num_clauses
    integer(int32) :: bin_cap, bin_top, w_cap, w_top, w_free_top
    integer(int32) :: dl, trail_len, q_head, heap_size
    integer(int32) :: bump_inc, seen_tok, lbd_tok
    integer(int32) :: active_learnts, next_reduce_learnts, reduce_inc
    integer(int32) :: restart_idx, next_restart
    integer(int64) :: rng_state, rnd_u32
    integer(int64) :: t_start, t_now, clock_rate, elapsed_ms

    integer(int32) :: ci, in_off, clen, k, j, lit, av, dup_mode
    integer(int32) :: confl, branch_v, bt_level, lbd_val, learnt_len
    integer(int32) :: new_ci, n1, n2, idx1, idx2, a_lit, a_val

    call init_phi_plus_lut()
    call system_clock(t_start, clock_rate)

    conflicts_out = 0
    props_out = 0
    deleted_out = 0
    int_ops_out = 0_int64
    status_out = STATUS_UNKNOWN

    if (num_vars <= 0) then
      if (num_in_clauses == 0) then
        status_out = STATUS_SAT
      else
        status_out = STATUS_UNSAT
      end if
      return
    end if

    clause_cap = max(64_int32, num_in_clauses * 2 + 128)
    in_off = 0
    do ci = 1, num_in_clauses
      in_off = in_off + max(0_int32, clause_lens_in(ci))
    end do
    arena_cap = max(256_int32, in_off * 2 + 1024)
    bin_cap = max(128_int32, num_in_clauses * 2 + 128)
    w_cap = max(128_int32, num_in_clauses * 2 + 128)

    allocate(arena(arena_cap))
    allocate(c_start(clause_cap), c_len(clause_cap), c_lbd(clause_cap))
    allocate(c_del(clause_cap), c_orig(clause_cap), c_pos(clause_cap))
    allocate(bin_head(2:2 * num_vars + 1), w_head(2:2 * num_vars + 1))
    allocate(bin_other(bin_cap), bin_cid(bin_cap), bin_next(bin_cap))
    allocate(w_clause(w_cap), w_blocker(w_cap), w_next(w_cap), w_free(w_cap))
    allocate(vals(num_vars), lvl(num_vars), rsn(num_vars), phase_save(num_vars), act(num_vars))
    allocate(trail(num_vars + 4), trail_lim(num_vars + num_assumps + 8))
    allocate(heap(num_vars), heap_pos(num_vars))
    allocate(seen(num_vars), lbd_seen(0:num_vars + num_assumps + 4))
    allocate(learnt_buf(num_vars + 4), tmp_clause(num_vars + 4))
    allocate(cand_idx(clause_cap))

    bin_head = 0
    bin_top = 0
    w_head = 0
    w_top = 0
    w_free_top = 0
    vals = -1
    lvl = 0
    rsn = 0
    seen = 0
    lbd_seen = 0
    seen_tok = 0
    lbd_tok = 0
    dl = 0
    trail_len = 0
    q_head = 0
    bump_inc = 0

    rng_state = iand(int(seed_in, int64), int(z'FFFFFFFF', int64))
    if (rng_state == 0_int64) rng_state = 1597_int64

    do k = 1, num_vars
      if (has_init_phase) then
        if (init_phase(k) /= 0) then
          phase_save(k) = 1
        else
          phase_save(k) = 0
        end if
      else
        call next_rng_u32(rng_state, rnd_u32)
        phase_save(k) = int(iand(rnd_u32, 1_int64), int32)
      end if
      call next_rng_u32(rng_state, rnd_u32)
      act(k) = int(mod(rnd_u32, 5_int64), int32)
      heap_pos(k) = 0
    end do
    heap_size = 0

    ! Load and normalize input clauses while bumping occurrence EVSIDS priors
    num_clauses = 0
    arena_top = 0
    in_off = 0

    do ci = 1, num_in_clauses
      clen = clause_lens_in(ci)
      if (clen <= 0) then
        status_out = STATUS_UNSAT
        return
      end if
      dup_mode = 0
      learnt_len = 0
      do k = 1, clen
        lit = flat_lits_in(in_off + k)
        av = abs(lit)
        if (av < 1 .or. av > num_vars) cycle
        do j = 1, learnt_len
          if (tmp_clause(j) == lit) then
            dup_mode = 1
            exit
          else if (tmp_clause(j) == -lit) then
            dup_mode = 2
            exit
          end if
        end do
        if (dup_mode == 2) exit
        if (dup_mode == 0) then
          learnt_len = learnt_len + 1
          tmp_clause(learnt_len) = lit
        else
          dup_mode = 0
        end if
      end do
      in_off = in_off + clen

      if (dup_mode == 2) cycle
      if (learnt_len == 0) then
        status_out = STATUS_UNSAT
        return
      else if (learnt_len == 1) then
        if (.not. enqueue_lit(tmp_clause(1), 0_int32)) then
          status_out = STATUS_UNSAT
          return
        end if
        av = abs(tmp_clause(1))
        act(av) = gloat_log_add_sub252(act(av), 0_int32)
      else
        call ensure_clause_space(learnt_len)
        num_clauses = num_clauses + 1
        c_start(num_clauses) = arena_top + 1
        c_len(num_clauses) = learnt_len
        c_lbd(num_clauses) = 0
        c_del(num_clauses) = 0
        c_orig(num_clauses) = 1
        c_pos(num_clauses) = 2
        do j = 1, learnt_len
          arena_top = arena_top + 1
          arena(arena_top) = tmp_clause(j)
          av = abs(tmp_clause(j))
          act(av) = gloat_log_add_sub252(act(av), 0_int32)
        end do
        call attach_clause_watches(num_clauses)
      end if
    end do

    do k = 1, num_vars
      if (vals(k) == -1) then
        heap_size = heap_size + 1
        heap(heap_size) = k
        heap_pos(k) = heap_size
      end if
    end do
    do k = heap_size / 2, 1, -1
      call heap_sift_down(k)
    end do

    ! Initial level-0 propagation
    confl = propagate_bcp()
    if (confl /= 0) then
      status_out = STATUS_UNSAT
      return
    end if

    active_learnts = 0
    next_reduce_learnts = max(256_int32, num_clauses)
    reduce_inc = max(64_int32, num_clauses / 4)
    restart_idx = 0
    next_restart = luby_seq(0) * 64

    ! Main 1-UIP CDCL loop
    do
      confl = propagate_bcp()
      if (confl /= 0) then
        conflicts_out = conflicts_out + 1
        if (dl == 0) then
          status_out = STATUS_UNSAT
          return
        end if
        if (conflicts_out >= max_conflicts) then
          status_out = STATUS_UNKNOWN
          return
        end if
        if (iand(conflicts_out, 63_int32) == 0 .and. max_wall_ms > 0) then
          call system_clock(t_now)
          elapsed_ms = ((t_now - t_start) * 1000_int64) / max(1_int64, clock_rate)
          if (elapsed_ms >= int(max_wall_ms, int64)) then
            status_out = STATUS_UNKNOWN
            return
          end if
        end if

        call analyze_1uip(confl, learnt_len, bt_level, lbd_val)
        call backtrack_to(bt_level)

        if (learnt_len == 1) then
          if (.not. enqueue_lit(learnt_buf(1), 0_int32)) then
            status_out = STATUS_UNSAT
            return
          end if
        else
          call ensure_clause_space(learnt_len)
          num_clauses = num_clauses + 1
          new_ci = num_clauses
          c_start(new_ci) = arena_top + 1
          c_len(new_ci) = learnt_len
          c_lbd(new_ci) = lbd_val
          c_del(new_ci) = 0
          c_orig(new_ci) = 0
          c_pos(new_ci) = 2
          do j = 1, learnt_len
            arena_top = arena_top + 1
            arena(arena_top) = learnt_buf(j)
          end do
          call attach_clause_watches(new_ci)
          active_learnts = active_learnts + 1
          if (.not. enqueue_lit(learnt_buf(1), new_ci)) then
            status_out = STATUS_UNSAT
            return
          end if
        end if

        bump_inc = bump_inc + 13
        if (bump_inc > 80000000_int32) then
          do j = 1, num_vars
            act(j) = max(0_int32, act(j) - 40000000_int32)
          end do
          bump_inc = bump_inc - 40000000_int32
        end if

        if (active_learnts >= next_reduce_learnts) then
          call reduce_learnt_db()
          next_reduce_learnts = max(active_learnts + 128_int32, next_reduce_learnts + max(64_int32, next_reduce_learnts / 10_int32))
        end if

        if (conflicts_out >= next_restart) then
          call backtrack_to(0_int32)
          restart_idx = restart_idx + 1
          next_restart = conflicts_out + luby_seq(restart_idx) * 64
        end if
      else
        ! Apply unit assumptions at levels 1..num_assumps before free branching
        branch_v = 0
        do while (dl < num_assumps)
          a_lit = assumps(dl + 1)
          a_val = eval_lit(a_lit)
          if (a_val == 1) then
            dl = dl + 1
            trail_lim(dl) = trail_len
          else if (a_val == 0) then
            status_out = STATUS_UNSAT
            return
          else
            dl = dl + 1
            trail_lim(dl) = trail_len
            if (.not. enqueue_lit(a_lit, 0_int32)) then
              status_out = STATUS_UNSAT
              return
            end if
            branch_v = -1
            exit
          end if
        end do
        if (branch_v == -1) cycle

        call pick_branch_var(branch_v)
        if (branch_v == 0) then
          do j = 1, num_vars
            if (vals(j) == 1) then
              assignment_out(j) = 1
            else
              assignment_out(j) = 0
            end if
          end do
          status_out = STATUS_SAT
          return
        end if

        dl = dl + 1
        trail_lim(dl) = trail_len
        if (phase_save(branch_v) == 1) then
          lit = branch_v
        else
          lit = -branch_v
        end if
        if (.not. enqueue_lit(lit, 0_int32)) then
          status_out = STATUS_UNSAT
          return
        end if
      end if
    end do

  contains

    pure function eval_lit(l) result(ev)
      integer(int32), intent(in) :: l
      integer(int32) :: ev, v
      v = abs(l)
      if (vals(v) == -1) then
        ev = -1
      else if (l > 0) then
        ev = vals(v)
      else
        ev = 1 - vals(v)
      end if
    end function eval_lit

    function enqueue_lit(l, reason_ci) result(ok)
      integer(int32), intent(in) :: l, reason_ci
      logical :: ok
      integer(int32) :: v, desired
      v = abs(l)
      if (l > 0) then
        desired = 1
      else
        desired = 0
      end if
      if (vals(v) /= -1) then
        ok = (vals(v) == desired)
        return
      end if
      vals(v) = desired
      phase_save(v) = desired
      lvl(v) = dl
      rsn(v) = reason_ci
      trail_len = trail_len + 1
      trail(trail_len) = l
      ok = .true.
    end function enqueue_lit

    subroutine push_bin_watch(l_idx, other_l, c_id)
      integer(int32), intent(in) :: l_idx, other_l, c_id
      integer(int32) :: new_cap
      integer(int32), allocatable :: t1(:), t2(:), t3(:)
      if (bin_top + 1 > bin_cap) then
        new_cap = bin_cap * 2
        allocate(t1(new_cap), t2(new_cap), t3(new_cap))
        t1(1:bin_top) = bin_other(1:bin_top)
        t2(1:bin_top) = bin_cid(1:bin_top)
        t3(1:bin_top) = bin_next(1:bin_top)
        call move_alloc(t1, bin_other)
        call move_alloc(t2, bin_cid)
        call move_alloc(t3, bin_next)
        bin_cap = new_cap
      end if
      bin_top = bin_top + 1
      bin_other(bin_top) = other_l
      bin_cid(bin_top) = c_id
      bin_next(bin_top) = bin_head(l_idx)
      bin_head(l_idx) = bin_top
    end subroutine push_bin_watch

    subroutine alloc_watch_node(node_id)
      integer(int32), intent(out) :: node_id
      integer(int32), allocatable :: tmp_c(:), tmp_b(:), tmp_n(:), tmp_f(:)
      integer(int32) :: new_cap
      if (w_free_top > 0) then
        node_id = w_free(w_free_top)
        w_free_top = w_free_top - 1
        return
      end if
      if (w_top + 1 > w_cap) then
        new_cap = w_cap * 2
        allocate(tmp_c(new_cap), tmp_b(new_cap), tmp_n(new_cap), tmp_f(new_cap))
        tmp_c(1:w_top) = w_clause(1:w_top)
        tmp_b(1:w_top) = w_blocker(1:w_top)
        tmp_n(1:w_top) = w_next(1:w_top)
        if (w_free_top > 0) tmp_f(1:w_free_top) = w_free(1:w_free_top)
        call move_alloc(tmp_c, w_clause)
        call move_alloc(tmp_b, w_blocker)
        call move_alloc(tmp_n, w_next)
        call move_alloc(tmp_f, w_free)
        w_cap = new_cap
      end if
      w_top = w_top + 1
      node_id = w_top
    end subroutine alloc_watch_node

    subroutine attach_clause_watches(c_id)
      integer(int32), intent(in) :: c_id
      integer(int32) :: s
      s = c_start(c_id)
      idx1 = lit_to_idx(arena(s))
      idx2 = lit_to_idx(arena(s + 1))
      if (c_len(c_id) == 2) then
        call push_bin_watch(idx1, arena(s + 1), c_id)
        call push_bin_watch(idx2, arena(s), c_id)
      else
        call alloc_watch_node(n1)
        w_clause(n1) = c_id
        w_blocker(n1) = arena(s + 1)
        w_next(n1) = w_head(idx1)
        w_head(idx1) = n1
        call alloc_watch_node(n2)
        w_clause(n2) = c_id
        w_blocker(n2) = arena(s)
        w_next(n2) = w_head(idx2)
        w_head(idx2) = n2
      end if
    end subroutine attach_clause_watches

    subroutine ensure_clause_space(need_lits)
      integer(int32), intent(in) :: need_lits
      integer(int32), allocatable :: t_arena(:), t1(:), t2(:), t3(:), t4(:), t5(:), t6(:), t7(:)
      integer(int32) :: new_cap
      if (num_clauses + 1 > clause_cap) then
        new_cap = clause_cap * 2
        allocate(t1(new_cap), t2(new_cap), t3(new_cap), t4(new_cap))
        allocate(t5(new_cap), t6(new_cap), t7(new_cap))
        t1(1:num_clauses) = c_start(1:num_clauses)
        t2(1:num_clauses) = c_len(1:num_clauses)
        t3(1:num_clauses) = c_lbd(1:num_clauses)
        t4(1:num_clauses) = c_del(1:num_clauses)
        t5(1:num_clauses) = c_orig(1:num_clauses)
        t7(1:num_clauses) = c_pos(1:num_clauses)
        call move_alloc(t1, c_start)
        call move_alloc(t2, c_len)
        call move_alloc(t3, c_lbd)
        call move_alloc(t4, c_del)
        call move_alloc(t5, c_orig)
        call move_alloc(t6, cand_idx)
        call move_alloc(t7, c_pos)
        clause_cap = new_cap
      end if
      if (arena_top + need_lits > arena_cap) then
        new_cap = max(arena_cap * 2, arena_top + need_lits + 1024)
        allocate(t_arena(new_cap))
        if (arena_top > 0) t_arena(1:arena_top) = arena(1:arena_top)
        call move_alloc(t_arena, arena)
        arena_cap = new_cap
      end if
    end subroutine ensure_clause_space

    function propagate_bcp() result(confl_ci)
      integer(int32) :: confl_ci
      integer(int32) :: p_lit, false_lit, f_idx, bn, other_l, other_v
      integer(int32) :: node, prev, nxt, start_k
      integer(int32) :: c_id, s, cl, first_lit, first_v, idx_k, lk, lk_idx
      logical :: moved

      confl_ci = 0
      do while (q_head < trail_len)
        q_head = q_head + 1
        p_lit = trail(q_head)
        props_out = props_out + 1
        false_lit = -p_lit
        f_idx = lit_to_idx(false_lit)

        ! Fast binary-clause propagation pass (zero watch movement, zero arena swaps)
        bn = bin_head(f_idx)
        do while (bn /= 0)
          other_l = bin_other(bn)
          other_v = eval_lit(other_l)
          int_ops_out = int_ops_out + 1_int64
          if (other_v == 0) then
            confl_ci = bin_cid(bn)
            q_head = trail_len
            return
          else if (other_v == -1) then
            if (.not. enqueue_lit(other_l, bin_cid(bn))) then
              confl_ci = bin_cid(bn)
              q_head = trail_len
              return
            end if
          end if
          bn = bin_next(bn)
        end do

        ! Long-clause (cl >= 3) watched-literal pass with blocker + circular c_pos scan
        node = w_head(f_idx)
        prev = 0
        do while (node /= 0)
          nxt = w_next(node)
          c_id = w_clause(node)
          int_ops_out = int_ops_out + 1_int64

          if (c_del(c_id) /= 0) then
            if (prev == 0) then
              w_head(f_idx) = nxt
            else
              w_next(prev) = nxt
            end if
            w_free_top = w_free_top + 1
            w_free(w_free_top) = node
            node = nxt
            cycle
          end if

          if (eval_lit(w_blocker(node)) == 1) then
            prev = node
            node = nxt
            cycle
          end if

          s = c_start(c_id)
          cl = c_len(c_id)
          if (arena(s) == false_lit) then
            arena(s) = arena(s + 1)
            arena(s + 1) = false_lit
          end if

          first_lit = arena(s)
          first_v = eval_lit(first_lit)
          if (first_v == 1) then
            w_blocker(node) = first_lit
            prev = node
            node = nxt
            cycle
          end if

          moved = .false.
          start_k = c_pos(c_id)
          if (start_k < 2 .or. start_k >= cl) start_k = 2

          do idx_k = start_k, cl - 1
            lk = arena(s + idx_k)
            if (eval_lit(lk) /= 0) then
              arena(s + 1) = lk
              arena(s + idx_k) = false_lit
              c_pos(c_id) = idx_k
              if (prev == 0) then
                w_head(f_idx) = nxt
              else
                w_next(prev) = nxt
              end if
              lk_idx = lit_to_idx(lk)
              w_blocker(node) = first_lit
              w_next(node) = w_head(lk_idx)
              w_head(lk_idx) = node
              moved = .true.
              exit
            end if
          end do

          if (.not. moved .and. start_k > 2) then
            do idx_k = 2, start_k - 1
              lk = arena(s + idx_k)
              if (eval_lit(lk) /= 0) then
                arena(s + 1) = lk
                arena(s + idx_k) = false_lit
                c_pos(c_id) = idx_k
                if (prev == 0) then
                  w_head(f_idx) = nxt
                else
                  w_next(prev) = nxt
                end if
                lk_idx = lit_to_idx(lk)
                w_blocker(node) = first_lit
                w_next(node) = w_head(lk_idx)
                w_head(lk_idx) = node
                moved = .true.
                exit
              end if
            end do
          end if

          if (moved) then
            node = nxt
            cycle
          end if

          w_blocker(node) = first_lit
          prev = node
          node = nxt
          if (first_v == 0) then
            confl_ci = c_id
            q_head = trail_len
            return
          else
            if (.not. enqueue_lit(first_lit, c_id)) then
              confl_ci = c_id
              q_head = trail_len
              return
            end if
          end if
        end do
      end do
    end function propagate_bcp

    subroutine heap_sift_up(pos_in)
      integer(int32), intent(in) :: pos_in
      integer(int32) :: p, v, par, pv
      p = pos_in
      v = heap(p)
      do while (p > 1)
        par = ishft(p, -1)
        pv = heap(par)
        if (act(pv) >= act(v)) exit
        heap(p) = pv
        heap_pos(pv) = p
        p = par
      end do
      heap(p) = v
      heap_pos(v) = p
    end subroutine heap_sift_up

    subroutine heap_sift_down(pos_in)
      integer(int32), intent(in) :: pos_in
      integer(int32) :: p, v, left_c, right_c, best_c, cv
      p = pos_in
      v = heap(p)
      do
        left_c = ishft(p, 1)
        if (left_c > heap_size) exit
        right_c = left_c + 1
        best_c = left_c
        if (right_c <= heap_size) then
          if (act(heap(right_c)) > act(heap(left_c))) best_c = right_c
        end if
        cv = heap(best_c)
        if (act(v) >= act(cv)) exit
        heap(p) = cv
        heap_pos(cv) = p
        p = best_c
      end do
      heap(p) = v
      heap_pos(v) = p
    end subroutine heap_sift_down

    subroutine heap_push(v)
      integer(int32), intent(in) :: v
      if (heap_pos(v) /= 0) return
      heap_size = heap_size + 1
      heap(heap_size) = v
      heap_pos(v) = heap_size
      call heap_sift_up(heap_size)
    end subroutine heap_push

    subroutine heap_pop(v_out)
      integer(int32), intent(out) :: v_out
      integer(int32) :: last_v
      if (heap_size <= 0) then
        v_out = 0
        return
      end if
      v_out = heap(1)
      heap_pos(v_out) = 0
      last_v = heap(heap_size)
      heap_size = heap_size - 1
      if (heap_size > 0) then
        heap(1) = last_v
        heap_pos(last_v) = 1
        call heap_sift_down(1_int32)
      end if
    end subroutine heap_pop

    subroutine pick_branch_var(v_out)
      integer(int32), intent(out) :: v_out
      integer(int32) :: tries, rv
      call next_rng_u32(rng_state, rnd_u32)
      if (mod(rnd_u32, 1000_int64) < 20_int64 .and. heap_size > 0) then
        do tries = 1, 8
          call next_rng_u32(rng_state, rnd_u32)
          rv = heap(int(mod(rnd_u32, int(heap_size, int64)), int32) + 1)
          if (vals(rv) == -1) then
            v_out = rv
            return
          end if
        end do
      end if
      do while (heap_size > 0)
        call heap_pop(rv)
        if (vals(rv) == -1) then
          v_out = rv
          return
        end if
      end do
      v_out = 0
    end subroutine pick_branch_var

    subroutine backtrack_to(target_dl)
      integer(int32), intent(in) :: target_dl
      integer(int32) :: lim, idx_t, l, v
      if (dl <= target_dl) return
      lim = trail_lim(target_dl + 1)
      do idx_t = trail_len, lim + 1, -1
        l = trail(idx_t)
        v = abs(l)
        vals(v) = -1
        rsn(v) = 0
        call heap_push(v)
      end do
      trail_len = lim
      q_head = lim
      dl = target_dl
    end subroutine backtrack_to

    subroutine analyze_1uip(confl_in, out_len, out_bt, out_lbd)
      integer(int32), intent(in) :: confl_in
      integer(int32), intent(out) :: out_len, out_bt, out_lbd
      integer(int32) :: cur_c, path_c, p_lit, t_idx, s, cl, idx_k
      integer(int32) :: q_lit, qv, qlvl, max_lvl, max_idx, swap_tmp, live_lbd

      seen_tok = seen_tok + 1
      path_c = 0
      p_lit = 0
      out_len = 1
      t_idx = trail_len
      cur_c = confl_in

      do
        if (cur_c /= 0) then
          s = c_start(cur_c)
          cl = c_len(cur_c)
          live_lbd = -1
          if (c_orig(cur_c) == 0 .and. c_lbd(cur_c) > 2) then
            lbd_tok = lbd_tok + 1
            live_lbd = 0
          end if
          do idx_k = 0, cl - 1
            q_lit = arena(s + idx_k)
            qv = abs(q_lit)
            qlvl = lvl(qv)
            if (live_lbd >= 0 .and. qlvl > 0) then
              if (lbd_seen(qlvl) /= lbd_tok) then
                lbd_seen(qlvl) = lbd_tok
                live_lbd = live_lbd + 1
              end if
            end if
            if (p_lit /= 0 .and. q_lit == p_lit) cycle
            if (seen(qv) /= seen_tok .and. qlvl > 0) then
              seen(qv) = seen_tok
              act(qv) = gloat_log_add_sub252(act(qv), bump_inc)
              if (heap_pos(qv) /= 0) call heap_sift_up(heap_pos(qv))
              int_ops_out = int_ops_out + 1_int64
              if (qlvl >= dl) then
                path_c = path_c + 1
              else
                out_len = out_len + 1
                learnt_buf(out_len) = q_lit
              end if
            end if
          end do
          if (live_lbd > 0 .and. live_lbd < c_lbd(cur_c)) c_lbd(cur_c) = live_lbd
        end if

        do while (t_idx >= 1)
          p_lit = trail(t_idx)
          t_idx = t_idx - 1
          if (seen(abs(p_lit)) == seen_tok) exit
        end do

        path_c = path_c - 1
        if (path_c <= 0) exit
        cur_c = rsn(abs(p_lit))
      end do

      learnt_buf(1) = -p_lit
      if (out_len == 1) then
        out_bt = 0
        out_lbd = 1
        return
      end if

      max_lvl = lvl(abs(learnt_buf(2)))
      max_idx = 2
      do idx_k = 3, out_len
        qlvl = lvl(abs(learnt_buf(idx_k)))
        if (qlvl > max_lvl) then
          max_lvl = qlvl
          max_idx = idx_k
        end if
      end do
      if (max_idx /= 2) then
        swap_tmp = learnt_buf(2)
        learnt_buf(2) = learnt_buf(max_idx)
        learnt_buf(max_idx) = swap_tmp
      end if
      out_bt = max_lvl

      if (out_len <= 2) then
        out_lbd = out_len
      else
        lbd_tok = lbd_tok + 1
        out_lbd = 0
        do idx_k = 1, out_len
          qlvl = lvl(abs(learnt_buf(idx_k)))
          if (qlvl > 0 .and. lbd_seen(qlvl) /= lbd_tok) then
            lbd_seen(qlvl) = lbd_tok
            out_lbd = out_lbd + 1
          end if
        end do
      end if
    end subroutine analyze_1uip

    subroutine reduce_learnt_db()
      integer(int32) :: n_cand, idx_c, l1, v1, target_drop, dropped
      integer(int32) :: i_s, j_s, gap, key_ci, key_score, cmp_ci, cmp_score
      integer(int32) :: nd, pr, nx

      n_cand = 0
      do idx_c = 1, num_clauses
        if (c_orig(idx_c) == 1 .or. c_del(idx_c) /= 0) cycle
        if (c_lbd(idx_c) <= 2 .or. c_len(idx_c) <= 2) cycle
        l1 = arena(c_start(idx_c))
        v1 = abs(l1)
        if (vals(v1) /= -1 .and. rsn(v1) == idx_c) cycle
        n_cand = n_cand + 1
        cand_idx(n_cand) = idx_c
      end do

      if (n_cand < 64) return

      ! Shellsort descending by (lbd * 1024 + len) so worst clauses are at 1..n_cand/2
      gap = n_cand / 2
      do while (gap >= 1)
        do i_s = gap + 1, n_cand
          key_ci = cand_idx(i_s)
          key_score = c_lbd(key_ci) * 1024 + c_len(key_ci)
          j_s = i_s
          do while (j_s > gap)
            cmp_ci = cand_idx(j_s - gap)
            cmp_score = c_lbd(cmp_ci) * 1024 + c_len(cmp_ci)
            if (cmp_score >= key_score) exit
            cand_idx(j_s) = cmp_ci
            j_s = j_s - gap
          end do
          cand_idx(j_s) = key_ci
        end do
        gap = gap / 2
      end do

      target_drop = n_cand / 2
      dropped = 0
      do i_s = 1, target_drop
        key_ci = cand_idx(i_s)
        c_del(key_ci) = 1
        dropped = dropped + 1
      end do

      ! Immediately unlink deleted watch nodes across all long-watch lists
      do gap = 2, 2 * num_vars + 1
        nd = w_head(gap)
        pr = 0
        do while (nd /= 0)
          nx = w_next(nd)
          if (c_del(w_clause(nd)) /= 0) then
            if (pr == 0) then
              w_head(gap) = nx
            else
              w_next(pr) = nx
            end if
            w_free_top = w_free_top + 1
            w_free(w_free_top) = nd
          else
            pr = nd
          end if
          nd = nx
        end do
      end do

      active_learnts = max(0_int32, active_learnts - dropped)
      deleted_out = deleted_out + dropped
    end subroutine reduce_learnt_db

  end subroutine run_cdcl_core

  subroutine solve_band_cdcl_f90( &
      num_vars, num_clauses, clause_lens, flat_lits, &
      enable_prefix_check, has_init_phase, init_phase, &
      num_assumps, assumps, max_conflicts, max_wall_ms, seed_in, &
      status_out, assignment_out, conflicts_out, props_out, deleted_out, &
      pruned_band_out, elapsed_us_out, int_ops_out)

    integer(int32), intent(in) :: num_vars, num_clauses
    integer(int32), intent(in) :: clause_lens(*), flat_lits(*)
    logical, intent(in) :: enable_prefix_check, has_init_phase
    integer(int32), intent(in) :: init_phase(*)
    integer(int32), intent(in) :: num_assumps, assumps(*)
    integer(int32), intent(in) :: max_conflicts, max_wall_ms, seed_in

    integer(int32), intent(out) :: status_out, assignment_out(*)
    integer(int32), intent(out) :: conflicts_out, props_out, deleted_out, pruned_band_out
    integer(int32), intent(out) :: elapsed_us_out
    integer(int64), intent(out) :: int_ops_out

    integer(int64) :: t0, t1, crate, sub_ops
    integer(int32) :: bi, lim_v, sub_nc, sub_nl, ci, cl, off_l, k
    logical :: sub_ok
    integer(int32), allocatable :: sub_lens(:), sub_lits(:), sub_assign(:)
    integer(int32) :: sub_status, sub_conf, sub_props, sub_del, budget, rem_conf, rem_ms, elapsed_ms

    call system_clock(t0, crate)
    conflicts_out = 0
    props_out = 0
    deleted_out = 0
    pruned_band_out = -1
    int_ops_out = 0_int64

    if (enable_prefix_check .and. num_assumps == 0 .and. num_vars > 13 .and. num_clauses >= 8) then
      off_l = 0
      do ci = 1, num_clauses
        off_l = off_l + max(0_int32, clause_lens(ci))
      end do
      allocate(sub_lens(num_clauses), sub_lits(max(1_int32, off_l)), sub_assign(num_vars))

      do bi = 1, size(FIB_BANDS)
        lim_v = FIB_BANDS(bi)
        if (lim_v >= num_vars) exit
        sub_nc = 0
        sub_nl = 0
        off_l = 0
        do ci = 1, num_clauses
          cl = clause_lens(ci)
          sub_ok = .true.
          do k = 1, cl
            if (abs(flat_lits(off_l + k)) > lim_v) then
              sub_ok = .false.
              exit
            end if
          end do
          if (sub_ok) then
            sub_nc = sub_nc + 1
            sub_lens(sub_nc) = cl
            sub_lits(sub_nl + 1 : sub_nl + cl) = flat_lits(off_l + 1 : off_l + cl)
            sub_nl = sub_nl + cl
          end if
          off_l = off_l + cl
        end do

        if (sub_nc >= 8) then
          budget = min(800_int32, 128_int32 * (bi + 1))
          call run_cdcl_core( &
            lim_v, sub_nc, sub_lens, sub_lits, &
            has_init_phase, init_phase, 0_int32, assumps, &
            budget, 30_int32, seed_in + bi * 17_int32, &
            sub_status, sub_assign, sub_conf, sub_props, sub_del, sub_ops)

          conflicts_out = conflicts_out + sub_conf
          props_out = props_out + sub_props
          deleted_out = deleted_out + sub_del
          int_ops_out = int_ops_out + sub_ops

          if (sub_status == STATUS_UNSAT) then
            status_out = STATUS_UNSAT
            pruned_band_out = bi
            call system_clock(t1)
            elapsed_us_out = int(((t1 - t0) * 1000000_int64) / max(1_int64, crate), int32)
            return
          end if
        end if
      end do
    end if

    call system_clock(t1)
    elapsed_ms = int(((t1 - t0) * 1000_int64) / max(1_int64, crate), int32)
    rem_conf = max(64_int32, max_conflicts - conflicts_out)
    rem_ms = max(20_int32, max_wall_ms - elapsed_ms)

    call run_cdcl_core( &
      num_vars, num_clauses, clause_lens, flat_lits, &
      has_init_phase, init_phase, num_assumps, assumps, &
      rem_conf, rem_ms, seed_in, &
      sub_status, assignment_out, sub_conf, sub_props, sub_del, sub_ops)

    status_out = sub_status
    conflicts_out = conflicts_out + sub_conf
    props_out = props_out + sub_props
    deleted_out = deleted_out + sub_del
    int_ops_out = int_ops_out + sub_ops

    call system_clock(t1)
    elapsed_us_out = int(((t1 - t0) * 1000000_int64) / max(1_int64, crate), int32)
  end subroutine solve_band_cdcl_f90

end module golden_band_cdcl_mod

program golden_band_cdcl_cli
  use, intrinsic :: iso_fortran_env, only: int32, int64, output_unit
  use, intrinsic :: iso_c_binding, only: c_int
  use golden_band_cdcl_mod
  implicit none

  character(len=256) :: mode_arg, file_arg
  integer :: nargs
  logical :: is_daemon

  nargs = command_argument_count()
  if (nargs >= 1) then
    call get_command_argument(1, mode_arg)
  else
    mode_arg = '--binary-stdio'
  end if

  if (trim(mode_arg) == '--daemon') then
    is_daemon = .true.
    call serve_binary_loop(is_daemon)
  else if (trim(mode_arg) == '--binary-stdio') then
    is_daemon = .false.
    call serve_binary_loop(is_daemon)
  else if (trim(mode_arg) == '--dimacs' .and. nargs >= 2) then
    call get_command_argument(2, file_arg)
    call run_dimacs_file(trim(file_arg))
  else
    write(output_unit, '(A)') 'Usage: golden_band_cdcl [--binary-stdio | --daemon | --dimacs <path.cnf>]'
    stop 2
  end if

contains

  subroutine serve_binary_loop(loop_forever)
    logical, intent(in) :: loop_forever
    integer(int32), target :: hdr(8), out_hdr(8)
    integer(int32), allocatable, target :: clause_lens(:), flat_lits(:), init_phase(:), assumps(:), assign_out(:)
    integer(int32) :: nv, nc, nl, max_conf, max_ms, seed_v, flags, n_assump
    logical :: pre_chk, has_ph, has_as, ok
    integer(int32) :: st, conf, props, del_c, p_band, el_us
    integer(int64) :: i_ops
    integer(c_int), parameter :: STDIN_FD = 0_c_int
    integer(c_int), parameter :: STDOUT_FD = 1_c_int

    do
      ok = c_read_exact(STDIN_FD, hdr, 8_int32)
      if (.not. ok) exit
      if (hdr(1) /= MAGIC_HEADER) exit

      nv       = hdr(2)
      nc       = hdr(3)
      nl       = hdr(4)
      max_conf = hdr(5)
      max_ms   = hdr(6)
      seed_v   = hdr(7)
      flags    = hdr(8)

      if (nv < 0) exit

      pre_chk = (iand(flags, 1_int32) /= 0)
      has_ph  = (iand(flags, 2_int32) /= 0)
      has_as  = (iand(flags, 4_int32) /= 0)

      allocate(clause_lens(max(1_int32, nc)))
      allocate(flat_lits(max(1_int32, nl)))
      allocate(init_phase(max(1_int32, nv)))
      allocate(assign_out(max(1_int32, nv)))

      if (nc > 0) then
        if (.not. c_read_exact(STDIN_FD, clause_lens, nc)) exit
      end if
      if (nl > 0) then
        if (.not. c_read_exact(STDIN_FD, flat_lits, nl)) exit
      end if
      if (has_ph .and. nv > 0) then
        if (.not. c_read_exact(STDIN_FD, init_phase, nv)) exit
      end if
      n_assump = 0
      if (has_as) then
        if (.not. c_read_exact(STDIN_FD, hdr(1), 1_int32)) exit
        n_assump = max(0_int32, hdr(1))
        allocate(assumps(max(1_int32, n_assump)))
        if (n_assump > 0) then
          if (.not. c_read_exact(STDIN_FD, assumps, n_assump)) exit
        end if
      else
        allocate(assumps(1))
        assumps(1) = 0
      end if

      call solve_band_cdcl_f90( &
        nv, nc, clause_lens, flat_lits, &
        pre_chk, has_ph, init_phase, &
        n_assump, assumps, max_conf, max_ms, seed_v, &
        st, assign_out, conf, props, del_c, p_band, el_us, i_ops)

      out_hdr(1) = st
      out_hdr(2) = conf
      out_hdr(3) = props
      out_hdr(4) = del_c
      out_hdr(5) = p_band
      out_hdr(6) = el_us
      out_hdr(7) = int(iand(i_ops, int(z'7FFFFFFF', int64)), int32)
      if (st == STATUS_SAT) then
        out_hdr(8) = nv
      else
        out_hdr(8) = 0
      end if

      if (.not. c_write_exact(STDOUT_FD, out_hdr, 8_int32)) exit
      if (st == STATUS_SAT .and. nv > 0) then
        if (.not. c_write_exact(STDOUT_FD, assign_out, nv)) exit
      end if

      deallocate(clause_lens, flat_lits, init_phase, assumps, assign_out)
      if (.not. loop_forever) exit
    end do
  end subroutine serve_binary_loop

  subroutine run_dimacs_file(path)
    character(len=*), intent(in) :: path
    integer :: u, ios, pos, tok_val, nv, nc, max_v, cur_len
    character(len=1024) :: line
    integer(int32), allocatable :: c_lens(:), f_lits(:), cur_cl(:), dummy_ph(:), dummy_as(:), assign_out(:)
    integer(int32) :: cap_c, cap_l, n_c, n_l, k_i
    integer(int32) :: st, conf, props, del_c, p_band, el_us
    integer(int64) :: i_ops
    integer(int32), allocatable :: tmp_arr(:)

    cap_c = 1024
    cap_l = 4096
    allocate(c_lens(cap_c), f_lits(cap_l), cur_cl(4096))
    n_c = 0
    n_l = 0
    nv = 0
    nc = 0
    max_v = 0
    cur_len = 0

    open(newunit=u, file=path, status='old', action='read', iostat=ios)
    if (ios /= 0) then
      write(output_unit, '(A)') 's ERROR_OPENING_DIMACS'
      stop 1
    end if

    do
      read(u, '(A)', iostat=ios) line
      if (ios /= 0) exit
      line = adjustl(line)
      if (len_trim(line) == 0) cycle
      if (line(1:1) == 'c' .or. line(1:1) == 'C') cycle
      if (line(1:1) == '%') exit
      if (line(1:1) == 'p' .or. line(1:1) == 'P') then
        pos = index(line, 'cnf')
        if (pos > 0) then
          read(line(pos + 3:), *, iostat=ios) nv, nc
        end if
        cycle
      end if

      pos = 1
      do while (pos <= len_trim(line))
        do while (pos <= len_trim(line) .and. line(pos:pos) <= ' ')
          pos = pos + 1
        end do
        if (pos > len_trim(line)) exit
        read(line(pos:), *, iostat=ios) tok_val
        if (ios /= 0) exit
        do while (pos <= len_trim(line) .and. line(pos:pos) > ' ')
          pos = pos + 1
        end do

        if (tok_val == 0) then
          if (n_c + 1 > cap_c) then
            allocate(tmp_arr(cap_c * 2))
            tmp_arr(1:n_c) = c_lens(1:n_c)
            call move_alloc(tmp_arr, c_lens)
            cap_c = cap_c * 2
          end if
          if (n_l + cur_len > cap_l) then
            allocate(tmp_arr(max(cap_l * 2, n_l + cur_len + 1024)))
            if (n_l > 0) tmp_arr(1:n_l) = f_lits(1:n_l)
            call move_alloc(tmp_arr, f_lits)
            cap_l = size(f_lits)
          end if
          n_c = n_c + 1
          c_lens(n_c) = cur_len
          if (cur_len > 0) then
            f_lits(n_l + 1 : n_l + cur_len) = cur_cl(1:cur_len)
            n_l = n_l + cur_len
          end if
          cur_len = 0
        else
          if (abs(tok_val) > max_v) max_v = abs(tok_val)
          if (cur_len < size(cur_cl)) then
            cur_len = cur_len + 1
            cur_cl(cur_len) = int(tok_val, int32)
          end if
        end if
      end do
    end do
    close(u)

    if (cur_len > 0) then
      n_c = n_c + 1
      c_lens(n_c) = cur_len
      f_lits(n_l + 1 : n_l + cur_len) = cur_cl(1:cur_len)
      n_l = n_l + cur_len
    end if
    if (max_v > nv) nv = max_v

    allocate(dummy_ph(max(1, nv)), dummy_as(1), assign_out(max(1, nv)))
    dummy_ph = 0
    dummy_as = 0

    call solve_band_cdcl_f90( &
      int(nv, int32), n_c, c_lens, f_lits, &
      .true., .false., dummy_ph, 0_int32, dummy_as, &
      100000_int32, 5000_int32, 1_int32, &
      st, assign_out, conf, props, del_c, p_band, el_us, i_ops)

    write(output_unit, '(A,I0,A,I0,A,I0)') 'c conflicts=', conf, ' propagations=', props, ' elapsed_us=', el_us
    if (st == STATUS_SAT) then
      write(output_unit, '(A)') 's SATISFIABLE'
      write(output_unit, '(A)', advance='no') 'v '
      do k_i = 1, nv
        if (assign_out(k_i) == 1) then
          write(output_unit, '(I0,A)', advance='no') k_i, ' '
        else
          write(output_unit, '(I0,A)', advance='no') -k_i, ' '
        end if
      end do
      write(output_unit, '(A)') '0'
    else if (st == STATUS_UNSAT) then
      write(output_unit, '(A)') 's UNSATISFIABLE'
    else
      write(output_unit, '(A)') 's UNKNOWN'
    end if
  end subroutine run_dimacs_file

end program golden_band_cdcl_cli
