! Reference Standard Modern Fortran 2018 Solvers (-O3 -mcpu=native -std=f2018)
! Provides idiomatic IEEE-754 real(real64) / integer(int32) Fortran 2018 baselines
! for head-to-head performance benchmarking against Numerak:
!   1. CMD_CDCL_F64   (1): Standard IEEE real64 float-VSIDS 1-UIP CDCL SAT solver
!   2. CMD_PROBSAT_F64(2): Standard IEEE real64 ProbSAT (cb=2.3) 3-SAT solver
!   3. CMD_CSP_LS_F64 (3): Standard IEEE real64 weighted Min-Conflicts/PAWS CSP solver
!   4. CMD_LU_F64     (4): Standard IEEE real64 partial-pivoting Gaussian elimination (dgesv)
!   5. CMD_SA_OPT_F64 (5): Standard IEEE real64 Simulated Annealing + Coordinate Search on 12D lattice

module ref_f2018_solvers_mod
  use, intrinsic :: iso_fortran_env, only: int8, int32, int64, real64
  use, intrinsic :: iso_c_binding, only: c_int, c_size_t, c_ptrdiff_t, c_ptr, c_loc, c_f_pointer
  implicit none
  private

  public :: c_read_i32, c_write_i32, c_read_f64, c_write_f64
  public :: solve_f2018_cdcl_f64
  public :: solve_f2018_probsat_f64
  public :: solve_f2018_csp_f64
  public :: solve_f2018_lu_f64
  public :: solve_f2018_sa12d_f64

  integer(int32), parameter, public :: REF_MAGIC = 20181597_int32
  integer(int32), parameter, public :: CMD_CDCL_F64    = 1_int32
  integer(int32), parameter, public :: CMD_PROBSAT_F64 = 2_int32
  integer(int32), parameter, public :: CMD_CSP_LS_F64  = 3_int32
  integer(int32), parameter, public :: CMD_LU_F64      = 4_int32
  integer(int32), parameter, public :: CMD_SA_OPT_F64  = 5_int32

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

  function c_read_bytes(fd, base_ptr, total_bytes) result(ok)
    integer(c_int), intent(in) :: fd
    type(c_ptr), intent(in) :: base_ptr
    integer(c_size_t), intent(in) :: total_bytes
    logical :: ok
    integer(c_size_t) :: done
    integer(c_ptrdiff_t) :: got
    integer(int8), pointer :: bview(:) => null()

    if (total_bytes == 0_c_size_t) then
      ok = .true.
      return
    end if
    call c_f_pointer(base_ptr, bview, [total_bytes])
    done = 0_c_size_t
    do while (done < total_bytes)
      got = posix_read(fd, c_loc(bview(done + 1_c_size_t)), total_bytes - done)
      if (got <= 0_c_ptrdiff_t) then
        ok = .false.
        return
      end if
      done = done + int(got, c_size_t)
    end do
    ok = .true.
  end function c_read_bytes

  function c_write_bytes(fd, base_ptr, total_bytes) result(ok)
    integer(c_int), intent(in) :: fd
    type(c_ptr), intent(in) :: base_ptr
    integer(c_size_t), intent(in) :: total_bytes
    logical :: ok
    integer(c_size_t) :: done
    integer(c_ptrdiff_t) :: put
    integer(int8), pointer :: bview(:) => null()

    if (total_bytes == 0_c_size_t) then
      ok = .true.
      return
    end if
    call c_f_pointer(base_ptr, bview, [total_bytes])
    done = 0_c_size_t
    do while (done < total_bytes)
      put = posix_write(fd, c_loc(bview(done + 1_c_size_t)), total_bytes - done)
      if (put <= 0_c_ptrdiff_t) then
        ok = .false.
        return
      end if
      done = done + int(put, c_size_t)
    end do
    ok = .true.
  end function c_write_bytes

  function c_read_i32(fd, arr, n) result(ok)
    integer(c_int), intent(in) :: fd
    integer(int32), target, intent(out) :: arr(*)
    integer(int32), intent(in) :: n
    logical :: ok
    if (n <= 0) then
      ok = .true.
      return
    end if
    ok = c_read_bytes(fd, c_loc(arr(1)), int(n, c_size_t) * 4_c_size_t)
  end function c_read_i32

  function c_write_i32(fd, arr, n) result(ok)
    integer(c_int), intent(in) :: fd
    integer(int32), target, intent(in) :: arr(*)
    integer(int32), intent(in) :: n
    logical :: ok
    if (n <= 0) then
      ok = .true.
      return
    end if
    ok = c_write_bytes(fd, c_loc(arr(1)), int(n, c_size_t) * 4_c_size_t)
  end function c_write_i32

  function c_read_f64(fd, arr, n) result(ok)
    integer(c_int), intent(in) :: fd
    real(real64), target, intent(out) :: arr(*)
    integer(int32), intent(in) :: n
    logical :: ok
    if (n <= 0) then
      ok = .true.
      return
    end if
    ok = c_read_bytes(fd, c_loc(arr(1)), int(n, c_size_t) * 8_c_size_t)
  end function c_read_f64

  function c_write_f64(fd, arr, n) result(ok)
    integer(c_int), intent(in) :: fd
    real(real64), target, intent(in) :: arr(*)
    integer(int32), intent(in) :: n
    logical :: ok
    if (n <= 0) then
      ok = .true.
      return
    end if
    ok = c_write_bytes(fd, c_loc(arr(1)), int(n, c_size_t) * 8_c_size_t)
  end function c_write_f64

  subroutine next_rng(state, rnd_u32, rnd_f64)
    integer(int64), intent(inout) :: state
    integer(int64), intent(out) :: rnd_u32
    real(real64), intent(out) :: rnd_f64
    integer(int64) :: mixed
    integer(int64), parameter :: MASK32 = int(z'FFFFFFFF', int64)
    state = iand(state + int(z'6D2B79F5', int64), MASK32)
    rnd_u32 = ieor(state, ishft(state, -15))
    rnd_u32 = iand(rnd_u32 * ior(state, 1_int64), MASK32)
    mixed = iand(ieor(rnd_u32, ishft(rnd_u32, -7)) * ior(rnd_u32, 61_int64), MASK32)
    rnd_u32 = iand(ieor(rnd_u32, iand(rnd_u32 + mixed, MASK32)), MASK32)
    rnd_u32 = iand(ieor(rnd_u32, ishft(rnd_u32, -14)), MASK32)
    rnd_f64 = real(rnd_u32, real64) / 4294967296.0_real64
  end subroutine next_rng

  pure function lit_idx(lit) result(idx)
    integer(int32), intent(in) :: lit
    integer(int32) :: idx
    if (lit > 0) then
      idx = ishft(lit, 1)
    else
      idx = ior(ishft(-lit, 1), 1_int32)
    end if
  end function lit_idx

  pure function luby(idx_in) result(val)
    integer(int32), intent(in) :: idx_in
    integer(int32) :: val, x, sz, sq
    x = max(0_int32, idx_in)
    sz = 1
    sq = 0
    do while (sz < x + 1)
      sq = sq + 1
      sz = ishft(sz, 1) + 1
    end do
    do while (sz - 1 /= x)
      sz = ishft(sz - 1, -1)
      sq = sq - 1
      x = mod(x, sz)
    end do
    val = ishft(1_int32, sq)
  end function luby

  ! ===========================================================================
  ! 1. Standard Fortran 2018 IEEE-754 real64 VSIDS 1-UIP CDCL SAT Solver
  ! ===========================================================================
  subroutine solve_f2018_cdcl_f64( &
      num_vars, num_in_clauses, clause_lens_in, flat_lits_in, &
      max_conflicts, max_wall_ms, seed_in, &
      status_out, assign_out, conflicts_out, props_out, elapsed_us_out, float_ops_out)

    integer(int32), intent(in) :: num_vars, num_in_clauses, max_conflicts, max_wall_ms, seed_in
    integer(int32), intent(in) :: clause_lens_in(*), flat_lits_in(*)
    integer(int32), intent(out) :: status_out, assign_out(*), conflicts_out, props_out, elapsed_us_out
    integer(int64), intent(out) :: float_ops_out

    integer(int32), allocatable :: arena(:), c_start(:), c_len(:), c_lbd(:), c_del(:), c_orig(:), c_pos(:)
    integer(int32), allocatable :: bin_head(:), bin_other(:), bin_cid(:), bin_next(:)
    integer(int32), allocatable :: w_head(:), w_clause(:), w_blk(:), w_next(:), w_free(:)
    integer(int32), allocatable :: vals(:), lvl(:), rsn(:), phase_save(:)
    real(real64), allocatable :: act(:)
    integer(int32), allocatable :: trail(:), trail_lim(:), heap(:), heap_pos(:)
    integer(int32), allocatable :: seen(:), lbd_seen(:), learnt_buf(:), tmp_cl(:), cand_idx(:)

    integer(int32) :: arena_cap, arena_top, clause_cap, num_clauses
    integer(int32) :: bin_cap, bin_top, w_cap, w_top, w_free_top
    integer(int32) :: dl, trail_len, q_head, heap_size, seen_tok, lbd_tok
    integer(int32) :: active_learnts, next_reduce, restart_idx, next_restart
    real(real64) :: var_inc, var_decay_inv, rnd_f
    integer(int64) :: rng_state, rnd_u, t0, t1, crate, el_ms
    integer(int32) :: ci, in_off, clen, k, j, lit, av, dup_mode
    integer(int32) :: confl, branch_v, bt_level, lbd_val, learnt_len, new_ci

    call system_clock(t0, crate)
    conflicts_out = 0
    props_out = 0
    float_ops_out = 0_int64
    status_out = 0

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
    allocate(c_del(clause_cap), c_orig(clause_cap), c_pos(clause_cap), cand_idx(clause_cap))
    allocate(bin_head(2:2 * num_vars + 1), w_head(2:2 * num_vars + 1))
    allocate(bin_other(bin_cap), bin_cid(bin_cap), bin_next(bin_cap))
    allocate(w_clause(w_cap), w_blk(w_cap), w_next(w_cap), w_free(w_cap))
    allocate(vals(num_vars), lvl(num_vars), rsn(num_vars), phase_save(num_vars), act(num_vars))
    allocate(trail(num_vars + 4), trail_lim(num_vars + 8), heap(num_vars), heap_pos(num_vars))
    allocate(seen(num_vars), lbd_seen(0:num_vars + 4), learnt_buf(num_vars + 4), tmp_cl(num_vars + 4))

    bin_head = 0; bin_top = 0
    w_head = 0; w_top = 0; w_free_top = 0
    vals = -1; lvl = 0; rsn = 0; seen = 0; lbd_seen = 0
    seen_tok = 0; lbd_tok = 0; dl = 0; trail_len = 0; q_head = 0
    var_inc = 1.0_real64
    var_decay_inv = 1.0_real64 / 0.95_real64

    rng_state = iand(int(seed_in, int64), int(z'FFFFFFFF', int64))
    if (rng_state == 0_int64) rng_state = 1597_int64

    do k = 1, num_vars
      call next_rng(rng_state, rnd_u, rnd_f)
      phase_save(k) = int(iand(rnd_u, 1_int64), int32)
      act(k) = rnd_f * 1.0e-4_real64
      float_ops_out = float_ops_out + 2_int64
      heap_pos(k) = 0
    end do
    heap_size = 0

    num_clauses = 0; arena_top = 0; in_off = 0
    do ci = 1, num_in_clauses
      clen = clause_lens_in(ci)
      if (clen <= 0) then
        status_out = 2
        call finish_timer()
        return
      end if
      dup_mode = 0; learnt_len = 0
      do k = 1, clen
        lit = flat_lits_in(in_off + k)
        av = abs(lit)
        if (av < 1 .or. av > num_vars) cycle
        do j = 1, learnt_len
          if (tmp_cl(j) == lit) then; dup_mode = 1; exit
          else if (tmp_cl(j) == -lit) then; dup_mode = 2; exit; end if
        end do
        if (dup_mode == 2) exit
        if (dup_mode == 0) then
          learnt_len = learnt_len + 1
          tmp_cl(learnt_len) = lit
        else
          dup_mode = 0
        end if
      end do
      in_off = in_off + clen
      if (dup_mode == 2) cycle
      if (learnt_len == 0) then
        status_out = 2; call finish_timer(); return
      else if (learnt_len == 1) then
        if (.not. enqueue_f(tmp_cl(1), 0_int32)) then
          status_out = 2; call finish_timer(); return
        end if
      else
        call ensure_space_f(learnt_len)
        num_clauses = num_clauses + 1
        c_start(num_clauses) = arena_top + 1
        c_len(num_clauses) = learnt_len
        c_lbd(num_clauses) = 0; c_del(num_clauses) = 0; c_orig(num_clauses) = 1; c_pos(num_clauses) = 2
        do j = 1, learnt_len
          arena_top = arena_top + 1
          arena(arena_top) = tmp_cl(j)
          av = abs(tmp_cl(j))
          act(av) = act(av) + 1.0_real64
          float_ops_out = float_ops_out + 1_int64
        end do
        call attach_watches_f(num_clauses)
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
      call sift_down_f(k)
    end do

    confl = prop_f()
    if (confl /= 0) then
      status_out = 2; call finish_timer(); return
    end if

    active_learnts = 0
    next_reduce = max(256_int32, num_clauses)
    restart_idx = 0
    next_restart = luby(0) * 64

    do
      confl = prop_f()
      if (confl /= 0) then
        conflicts_out = conflicts_out + 1
        if (dl == 0) then
          status_out = 2; call finish_timer(); return
        end if
        if (conflicts_out >= max_conflicts) then
          status_out = 0; call finish_timer(); return
        end if
        if (iand(conflicts_out, 63_int32) == 0 .and. max_wall_ms > 0) then
          call system_clock(t1)
          el_ms = ((t1 - t0) * 1000_int64) / max(1_int64, crate)
          if (el_ms >= int(max_wall_ms, int64)) then
            status_out = 0; call finish_timer(); return
          end if
        end if

        call analyze_f(confl, learnt_len, bt_level, lbd_val)
        call backtrack_f(bt_level)

        if (learnt_len == 1) then
          if (.not. enqueue_f(learnt_buf(1), 0_int32)) then
            status_out = 2; call finish_timer(); return
          end if
        else
          call ensure_space_f(learnt_len)
          num_clauses = num_clauses + 1
          new_ci = num_clauses
          c_start(new_ci) = arena_top + 1
          c_len(new_ci) = learnt_len
          c_lbd(new_ci) = lbd_val; c_del(new_ci) = 0; c_orig(new_ci) = 0; c_pos(new_ci) = 2
          do j = 1, learnt_len
            arena_top = arena_top + 1
            arena(arena_top) = learnt_buf(j)
          end do
          call attach_watches_f(new_ci)
          active_learnts = active_learnts + 1
          if (.not. enqueue_f(learnt_buf(1), new_ci)) then
            status_out = 2; call finish_timer(); return
          end if
        end if

        var_inc = var_inc * var_decay_inv
        float_ops_out = float_ops_out + 1_int64
        if (var_inc > 1.0e100_real64) then
          do j = 1, num_vars
            act(j) = act(j) * 1.0e-100_real64
          end do
          var_inc = var_inc * 1.0e-100_real64
          float_ops_out = float_ops_out + int(num_vars + 1, int64)
        end if

        if (active_learnts >= next_reduce) then
          call reduce_db_f()
          next_reduce = max(active_learnts + 128_int32, next_reduce + max(64_int32, next_reduce / 10_int32))
        end if
        if (conflicts_out >= next_restart) then
          call backtrack_f(0_int32)
          restart_idx = restart_idx + 1
          next_restart = conflicts_out + luby(restart_idx) * 64
        end if
      else
        call pick_var_f(branch_v)
        if (branch_v == 0) then
          do j = 1, num_vars
            if (vals(j) == 1) then; assign_out(j) = 1; else; assign_out(j) = 0; end if
          end do
          status_out = 1
          call finish_timer()
          return
        end if
        dl = dl + 1
        trail_lim(dl) = trail_len
        if (phase_save(branch_v) == 1) then; lit = branch_v; else; lit = -branch_v; end if
        if (.not. enqueue_f(lit, 0_int32)) then
          status_out = 2; call finish_timer(); return
        end if
      end if
    end do

  contains

    subroutine finish_timer()
      call system_clock(t1)
      elapsed_us_out = int(((t1 - t0) * 1000000_int64) / max(1_int64, crate), int32)
    end subroutine finish_timer

    pure function ev_lit_f(l) result(ev)
      integer(int32), intent(in) :: l
      integer(int32) :: ev, v
      v = abs(l)
      if (vals(v) == -1) then; ev = -1
      else if (l > 0) then; ev = vals(v)
      else; ev = 1 - vals(v); end if
    end function ev_lit_f

    function enqueue_f(l, r_ci) result(ok)
      integer(int32), intent(in) :: l, r_ci
      logical :: ok
      integer(int32) :: v, des
      v = abs(l)
      if (l > 0) then; des = 1; else; des = 0; end if
      if (vals(v) /= -1) then; ok = (vals(v) == des); return; end if
      vals(v) = des; phase_save(v) = des; lvl(v) = dl; rsn(v) = r_ci
      trail_len = trail_len + 1; trail(trail_len) = l
      ok = .true.
    end function enqueue_f

    subroutine ensure_space_f(need_l)
      integer(int32), intent(in) :: need_l
      integer(int32), allocatable :: ta(:), t1(:), t2(:), t3(:), t4(:), t5(:), t6(:), t7(:)
      integer(int32) :: nc
      if (num_clauses + 1 > clause_cap) then
        nc = clause_cap * 2
        allocate(t1(nc), t2(nc), t3(nc), t4(nc), t5(nc), t6(nc), t7(nc))
        t1(1:num_clauses) = c_start(1:num_clauses)
        t2(1:num_clauses) = c_len(1:num_clauses)
        t3(1:num_clauses) = c_lbd(1:num_clauses)
        t4(1:num_clauses) = c_del(1:num_clauses)
        t5(1:num_clauses) = c_orig(1:num_clauses)
        t7(1:num_clauses) = c_pos(1:num_clauses)
        call move_alloc(t1, c_start); call move_alloc(t2, c_len); call move_alloc(t3, c_lbd)
        call move_alloc(t4, c_del); call move_alloc(t5, c_orig); call move_alloc(t6, cand_idx)
        call move_alloc(t7, c_pos)
        clause_cap = nc
      end if
      if (arena_top + need_l > arena_cap) then
        nc = max(arena_cap * 2, arena_top + need_l + 1024)
        allocate(ta(nc))
        if (arena_top > 0) ta(1:arena_top) = arena(1:arena_top)
        call move_alloc(ta, arena)
        arena_cap = nc
      end if
    end subroutine ensure_space_f

    subroutine push_bin_f(li, ol, cid)
      integer(int32), intent(in) :: li, ol, cid
      integer(int32) :: nc
      integer(int32), allocatable :: t1(:), t2(:), t3(:)
      if (bin_top + 1 > bin_cap) then
        nc = bin_cap * 2
        allocate(t1(nc), t2(nc), t3(nc))
        t1(1:bin_top) = bin_other(1:bin_top); t2(1:bin_top) = bin_cid(1:bin_top); t3(1:bin_top) = bin_next(1:bin_top)
        call move_alloc(t1, bin_other); call move_alloc(t2, bin_cid); call move_alloc(t3, bin_next)
        bin_cap = nc
      end if
      bin_top = bin_top + 1
      bin_other(bin_top) = ol; bin_cid(bin_top) = cid
      bin_next(bin_top) = bin_head(li); bin_head(li) = bin_top
    end subroutine push_bin_f

    subroutine alloc_wn_f(nid)
      integer(int32), intent(out) :: nid
      integer(int32) :: nc
      integer(int32), allocatable :: t1(:), t2(:), t3(:), t4(:)
      if (w_free_top > 0) then
        nid = w_free(w_free_top); w_free_top = w_free_top - 1; return
      end if
      if (w_top + 1 > w_cap) then
        nc = w_cap * 2
        allocate(t1(nc), t2(nc), t3(nc), t4(nc))
        t1(1:w_top) = w_clause(1:w_top); t2(1:w_top) = w_blk(1:w_top); t3(1:w_top) = w_next(1:w_top)
        if (w_free_top > 0) t4(1:w_free_top) = w_free(1:w_free_top)
        call move_alloc(t1, w_clause); call move_alloc(t2, w_blk)
        call move_alloc(t3, w_next); call move_alloc(t4, w_free)
        w_cap = nc
      end if
      w_top = w_top + 1; nid = w_top
    end subroutine alloc_wn_f

    subroutine attach_watches_f(cid)
      integer(int32), intent(in) :: cid
      integer(int32) :: s, i1, i2, wn1, wn2
      s = c_start(cid)
      i1 = lit_idx(arena(s)); i2 = lit_idx(arena(s + 1))
      if (c_len(cid) == 2) then
        call push_bin_f(i1, arena(s + 1), cid)
        call push_bin_f(i2, arena(s), cid)
      else
        call alloc_wn_f(wn1)
        w_clause(wn1) = cid; w_blk(wn1) = arena(s + 1); w_next(wn1) = w_head(i1); w_head(i1) = wn1
        call alloc_wn_f(wn2)
        w_clause(wn2) = cid; w_blk(wn2) = arena(s); w_next(wn2) = w_head(i2); w_head(i2) = wn2
      end if
    end subroutine attach_watches_f

    function prop_f() result(confl_ci)
      integer(int32) :: confl_ci
      integer(int32) :: pl, fl, fi, bn, ol, ov, nd, pr, nx, sk
      integer(int32) :: cid, s, cl, flit, fv, ik, lk, li
      logical :: mv

      confl_ci = 0
      do while (q_head < trail_len)
        q_head = q_head + 1
        pl = trail(q_head)
        props_out = props_out + 1
        fl = -pl; fi = lit_idx(fl)

        bn = bin_head(fi)
        do while (bn /= 0)
          ol = bin_other(bn); ov = ev_lit_f(ol)
          if (ov == 0) then; confl_ci = bin_cid(bn); q_head = trail_len; return
          else if (ov == -1) then
            if (.not. enqueue_f(ol, bin_cid(bn))) then
              confl_ci = bin_cid(bn); q_head = trail_len; return
            end if
          end if
          bn = bin_next(bn)
        end do

        nd = w_head(fi); pr = 0
        do while (nd /= 0)
          nx = w_next(nd); cid = w_clause(nd)
          if (c_del(cid) /= 0) then
            if (pr == 0) then; w_head(fi) = nx; else; w_next(pr) = nx; end if
            w_free_top = w_free_top + 1; w_free(w_free_top) = nd; nd = nx; cycle
          end if
          if (ev_lit_f(w_blk(nd)) == 1) then; pr = nd; nd = nx; cycle; end if
          s = c_start(cid); cl = c_len(cid)
          if (arena(s) == fl) then; arena(s) = arena(s + 1); arena(s + 1) = fl; end if
          flit = arena(s); fv = ev_lit_f(flit)
          if (fv == 1) then; w_blk(nd) = flit; pr = nd; nd = nx; cycle; end if

          mv = .false.
          sk = c_pos(cid); if (sk < 2 .or. sk >= cl) sk = 2
          do ik = sk, cl - 1
            lk = arena(s + ik)
            if (ev_lit_f(lk) /= 0) then
              arena(s + 1) = lk; arena(s + ik) = fl; c_pos(cid) = ik
              if (pr == 0) then; w_head(fi) = nx; else; w_next(pr) = nx; end if
              li = lit_idx(lk); w_blk(nd) = flit; w_next(nd) = w_head(li); w_head(li) = nd
              mv = .true.; exit
            end if
          end do
          if (.not. mv .and. sk > 2) then
            do ik = 2, sk - 1
              lk = arena(s + ik)
              if (ev_lit_f(lk) /= 0) then
                arena(s + 1) = lk; arena(s + ik) = fl; c_pos(cid) = ik
                if (pr == 0) then; w_head(fi) = nx; else; w_next(pr) = nx; end if
                li = lit_idx(lk); w_blk(nd) = flit; w_next(nd) = w_head(li); w_head(li) = nd
                mv = .true.; exit
              end if
            end do
          end if
          if (mv) then; nd = nx; cycle; end if

          w_blk(nd) = flit; pr = nd; nd = nx
          if (fv == 0) then; confl_ci = cid; q_head = trail_len; return
          else
            if (.not. enqueue_f(flit, cid)) then; confl_ci = cid; q_head = trail_len; return; end if
          end if
        end do
      end do
    end function prop_f

    subroutine sift_up_f(p_in)
      integer(int32), intent(in) :: p_in
      integer(int32) :: p, v, par, pv
      p = p_in; v = heap(p)
      do while (p > 1)
        par = ishft(p, -1); pv = heap(par)
        float_ops_out = float_ops_out + 1_int64
        if (act(pv) >= act(v)) exit
        heap(p) = pv; heap_pos(pv) = p; p = par
      end do
      heap(p) = v; heap_pos(v) = p
    end subroutine sift_up_f

    subroutine sift_down_f(p_in)
      integer(int32), intent(in) :: p_in
      integer(int32) :: p, v, lc, rc, bc, cv
      p = p_in; v = heap(p)
      do
        lc = ishft(p, 1); if (lc > heap_size) exit
        rc = lc + 1; bc = lc
        if (rc <= heap_size) then
          float_ops_out = float_ops_out + 1_int64
          if (act(heap(rc)) > act(heap(lc))) bc = rc
        end if
        cv = heap(bc)
        float_ops_out = float_ops_out + 1_int64
        if (act(v) >= act(cv)) exit
        heap(p) = cv; heap_pos(cv) = p; p = bc
      end do
      heap(p) = v; heap_pos(v) = p
    end subroutine sift_down_f

    subroutine push_heap_f(v)
      integer(int32), intent(in) :: v
      if (heap_pos(v) /= 0) return
      heap_size = heap_size + 1; heap(heap_size) = v; heap_pos(v) = heap_size
      call sift_up_f(heap_size)
    end subroutine push_heap_f

    subroutine pop_heap_f(vo)
      integer(int32), intent(out) :: vo
      integer(int32) :: lv
      if (heap_size <= 0) then; vo = 0; return; end if
      vo = heap(1); heap_pos(vo) = 0; lv = heap(heap_size); heap_size = heap_size - 1
      if (heap_size > 0) then; heap(1) = lv; heap_pos(lv) = 1; call sift_down_f(1_int32); end if
    end subroutine pop_heap_f

    subroutine pick_var_f(vo)
      integer(int32), intent(out) :: vo
      integer(int32) :: tr, rv
      call next_rng(rng_state, rnd_u, rnd_f)
      if (rnd_f < 0.02_real64 .and. heap_size > 0) then
        do tr = 1, 8
          call next_rng(rng_state, rnd_u, rnd_f)
          rv = heap(int(mod(rnd_u, int(heap_size, int64)), int32) + 1)
          if (vals(rv) == -1) then; vo = rv; return; end if
        end do
      end if
      do while (heap_size > 0)
        call pop_heap_f(rv)
        if (vals(rv) == -1) then; vo = rv; return; end if
      end do
      vo = 0
    end subroutine pick_var_f

    subroutine backtrack_f(tdl)
      integer(int32), intent(in) :: tdl
      integer(int32) :: lim, it, l, v
      if (dl <= tdl) return
      lim = trail_lim(tdl + 1)
      do it = trail_len, lim + 1, -1
        l = trail(it); v = abs(l); vals(v) = -1; rsn(v) = 0
        call push_heap_f(v)
      end do
      trail_len = lim; q_head = lim; dl = tdl
    end subroutine backtrack_f

    subroutine analyze_f(c_in, olen, obt, olbd)
      integer(int32), intent(in) :: c_in
      integer(int32), intent(out) :: olen, obt, olbd
      integer(int32) :: cc, pc, pl, ti, s, cl, ik, ql, qv, qlv, ml, mi, stmp

      seen_tok = seen_tok + 1; pc = 0; pl = 0; olen = 1; ti = trail_len; cc = c_in
      do
        if (cc /= 0) then
          s = c_start(cc); cl = c_len(cc)
          do ik = 0, cl - 1
            ql = arena(s + ik)
            if (pl /= 0 .and. ql == pl) cycle
            qv = abs(ql); qlv = lvl(qv)
            if (seen(qv) /= seen_tok .and. qlv > 0) then
              seen(qv) = seen_tok
              act(qv) = act(qv) + var_inc
              float_ops_out = float_ops_out + 1_int64
              if (heap_pos(qv) /= 0) call sift_up_f(heap_pos(qv))
              if (qlv >= dl) then; pc = pc + 1
              else; olen = olen + 1; learnt_buf(olen) = ql; end if
            end if
          end do
        end if
        do while (ti >= 1)
          pl = trail(ti); ti = ti - 1
          if (seen(abs(pl)) == seen_tok) exit
        end do
        pc = pc - 1
        if (pc <= 0) exit
        cc = rsn(abs(pl))
      end do

      learnt_buf(1) = -pl
      if (olen == 1) then; obt = 0; olbd = 1; return; end if
      ml = lvl(abs(learnt_buf(2))); mi = 2
      do ik = 3, olen
        qlv = lvl(abs(learnt_buf(ik)))
        if (qlv > ml) then; ml = qlv; mi = ik; end if
      end do
      if (mi /= 2) then; stmp = learnt_buf(2); learnt_buf(2) = learnt_buf(mi); learnt_buf(mi) = stmp; end if
      obt = ml
      if (olen <= 2) then; olbd = olen
      else
        lbd_tok = lbd_tok + 1; olbd = 0
        do ik = 1, olen
          qlv = lvl(abs(learnt_buf(ik)))
          if (qlv > 0 .and. lbd_seen(qlv) /= lbd_tok) then
            lbd_seen(qlv) = lbd_tok; olbd = olbd + 1
          end if
        end do
      end if
    end subroutine analyze_f

    subroutine reduce_db_f()
      integer(int32) :: nc, ic, l1, v1, td, dr, is, js, gp, kci, ks, cci, cs, nd, pr, nx
      nc = 0
      do ic = 1, num_clauses
        if (c_orig(ic) == 1 .or. c_del(ic) /= 0) cycle
        if (c_lbd(ic) <= 2 .or. c_len(ic) <= 2) cycle
        l1 = arena(c_start(ic)); v1 = abs(l1)
        if (vals(v1) /= -1 .and. rsn(v1) == ic) cycle
        nc = nc + 1; cand_idx(nc) = ic
      end do
      if (nc < 64) return
      gp = nc / 2
      do while (gp >= 1)
        do is = gp + 1, nc
          kci = cand_idx(is); ks = c_lbd(kci) * 1024 + c_len(kci); js = is
          do while (js > gp)
            cci = cand_idx(js - gp); cs = c_lbd(cci) * 1024 + c_len(cci)
            if (cs >= ks) exit
            cand_idx(js) = cci; js = js - gp
          end do
          cand_idx(js) = kci
        end do
        gp = gp / 2
      end do
      td = nc / 2; dr = 0
      do is = 1, td
        c_del(cand_idx(is)) = 1; dr = dr + 1
      end do
      do gp = 2, 2 * num_vars + 1
        nd = w_head(gp); pr = 0
        do while (nd /= 0)
          nx = w_next(nd)
          if (c_del(w_clause(nd)) /= 0) then
            if (pr == 0) then; w_head(gp) = nx; else; w_next(pr) = nx; end if
            w_free_top = w_free_top + 1; w_free(w_free_top) = nd
          else; pr = nd; end if
          nd = nx
        end do
      end do
      active_learnts = max(0_int32, active_learnts - dr)
    end subroutine reduce_db_f

  end subroutine solve_f2018_cdcl_f64

  ! ===========================================================================
  ! 2. Standard Fortran 2018 IEEE-754 real64 CPU ProbSAT (cb = 2.3) 3-SAT Solver
  ! ===========================================================================
  subroutine solve_f2018_probsat_f64( &
      num_vars, num_clauses, flat_3lits, max_flips, num_restarts, seed_in, &
      status_out, assign_out, total_flips_out, elapsed_us_out, float_ops_out)

    integer(int32), intent(in) :: num_vars, num_clauses, max_flips, num_restarts, seed_in
    integer(int32), intent(in) :: flat_3lits(3, num_clauses)
    integer(int32), intent(out) :: status_out, assign_out(*), total_flips_out, elapsed_us_out
    integer(int64), intent(out) :: float_ops_out

    real(real64) :: w_lut(0:64), probs(3), sum_p, r_draw, acc_p
    integer(int32), allocatable :: x(:), sat_cnt(:), unsat_list(:), pos_unsat(:)
    integer(int32), allocatable :: occ_cnt(:), occ_off(:), occ_cl(:)
    integer(int32) :: num_unsat, rst, flip_i, pick_u, cl_id, k, lit, v, brk, chosen_v
    integer(int32) :: idx_o, c2, l2, sc_old, sc_new
    integer(int64) :: rng_state, rnd_u, t0, t1, crate

    call system_clock(t0, crate)
    status_out = 0
    total_flips_out = 0
    float_ops_out = 0_int64

    do k = 0, 64
      w_lut(k) = 2.3_real64 ** (-real(k, real64))
    end do

    allocate(x(num_vars), sat_cnt(num_clauses), unsat_list(num_clauses), pos_unsat(num_clauses))
    allocate(occ_cnt(2:2 * num_vars + 1), occ_off(2:2 * num_vars + 2), occ_cl(3 * num_clauses))

    occ_cnt = 0
    do cl_id = 1, num_clauses
      do k = 1, 3
        lit = flat_3lits(k, cl_id)
        occ_cnt(lit_idx(lit)) = occ_cnt(lit_idx(lit)) + 1
      end do
    end do
    occ_off(2) = 1
    do k = 2, 2 * num_vars + 1
      occ_off(k + 1) = occ_off(k) + occ_cnt(k)
      occ_cnt(k) = 0
    end do
    do cl_id = 1, num_clauses
      do k = 1, 3
        idx_o = lit_idx(flat_3lits(k, cl_id))
        occ_cl(occ_off(idx_o) + occ_cnt(idx_o)) = cl_id
        occ_cnt(idx_o) = occ_cnt(idx_o) + 1
      end do
    end do

    rng_state = iand(int(seed_in, int64), int(z'FFFFFFFF', int64))
    if (rng_state == 0_int64) rng_state = 1597_int64

    do rst = 1, max(1_int32, num_restarts)
      do v = 1, num_vars
        call next_rng(rng_state, rnd_u, r_draw)
        x(v) = int(iand(rnd_u, 1_int64), int32)
      end do

      num_unsat = 0
      pos_unsat = 0
      do cl_id = 1, num_clauses
        sc_new = 0
        do k = 1, 3
          lit = flat_3lits(k, cl_id)
          if ((lit > 0 .and. x(lit) == 1) .or. (lit < 0 .and. x(-lit) == 0)) sc_new = sc_new + 1
        end do
        sat_cnt(cl_id) = sc_new
        if (sc_new == 0) then
          num_unsat = num_unsat + 1
          unsat_list(num_unsat) = cl_id
          pos_unsat(cl_id) = num_unsat
        end if
      end do

      do flip_i = 1, max_flips
        if (num_unsat == 0) then
          assign_out(1:num_vars) = x(1:num_vars)
          status_out = 1
          call system_clock(t1)
          elapsed_us_out = int(((t1 - t0) * 1000000_int64) / max(1_int64, crate), int32)
          return
        end if

        total_flips_out = total_flips_out + 1
        call next_rng(rng_state, rnd_u, r_draw)
        pick_u = int(mod(rnd_u, int(num_unsat, int64)), int32) + 1
        cl_id = unsat_list(pick_u)

        sum_p = 0.0_real64
        do k = 1, 3
          v = abs(flat_3lits(k, cl_id))
          if (x(v) == 1) then; l2 = v; else; l2 = -v; end if
          idx_o = lit_idx(l2)
          brk = 0
          do c2 = occ_off(idx_o), occ_off(idx_o + 1) - 1
            if (sat_cnt(occ_cl(c2)) == 1) brk = brk + 1
          end do
          probs(k) = w_lut(min(64_int32, brk))
          sum_p = sum_p + probs(k)
          float_ops_out = float_ops_out + 1_int64
        end do

        call next_rng(rng_state, rnd_u, r_draw)
        r_draw = r_draw * sum_p
        float_ops_out = float_ops_out + 2_int64
        chosen_v = abs(flat_3lits(3, cl_id))
        acc_p = 0.0_real64
        do k = 1, 3
          acc_p = acc_p + probs(k)
          float_ops_out = float_ops_out + 2_int64
          if (r_draw <= acc_p) then
            chosen_v = abs(flat_3lits(k, cl_id))
            exit
          end if
        end do

        ! Flip chosen_v and update sat_cnt + unsat_list incrementally in O(degree)
        if (x(chosen_v) == 1) then; lit = chosen_v; else; lit = -chosen_v; end if
        x(chosen_v) = 1 - x(chosen_v)

        ! Clauses losing true literal `lit`
        idx_o = lit_idx(lit)
        do c2 = occ_off(idx_o), occ_off(idx_o + 1) - 1
          cl_id = occ_cl(c2)
          sc_old = sat_cnt(cl_id)
          sc_new = sc_old - 1
          sat_cnt(cl_id) = sc_new
          if (sc_new == 0) then
            num_unsat = num_unsat + 1
            unsat_list(num_unsat) = cl_id
            pos_unsat(cl_id) = num_unsat
          end if
        end do

        ! Clauses gaining true literal `-lit`
        idx_o = lit_idx(-lit)
        do c2 = occ_off(idx_o), occ_off(idx_o + 1) - 1
          cl_id = occ_cl(c2)
          sc_old = sat_cnt(cl_id)
          sc_new = sc_old + 1
          sat_cnt(cl_id) = sc_new
          if (sc_old == 0) then
            pick_u = pos_unsat(cl_id)
            unsat_list(pick_u) = unsat_list(num_unsat)
            pos_unsat(unsat_list(pick_u)) = pick_u
            pos_unsat(cl_id) = 0
            num_unsat = num_unsat - 1
          end if
        end do
      end do
    end do

    call system_clock(t1)
    elapsed_us_out = int(((t1 - t0) * 1000000_int64) / max(1_int64, crate), int32)
  end subroutine solve_f2018_probsat_f64

  ! ===========================================================================
  ! 3. Standard Fortran 2018 IEEE-754 real64 Multi-Valued CSP Local Search
  ! ===========================================================================
  subroutine solve_f2018_csp_f64( &
      num_vars, num_ch, num_edges, edge_uv, forbid_mat, max_steps, num_restarts, seed_in, &
      status_out, assign_out, steps_used_out, elapsed_us_out, float_ops_out)

    integer(int32), intent(in) :: num_vars, num_ch, num_edges, max_steps, num_restarts, seed_in
    integer(int32), intent(in) :: edge_uv(2, num_edges)
    integer(int32), intent(in) :: forbid_mat(num_ch * num_ch * num_edges)
    integer(int32), intent(out) :: status_out, assign_out(*), steps_used_out, elapsed_us_out
    integer(int64), intent(out) :: float_ops_out

    integer(int32), allocatable :: x(:), deg(:), adj_off(:), adj_ei(:), adj_peer(:), adj_isu(:)
    real(real64), allocatable :: edge_w(:), ch_cost(:), probs(:)
    integer(int32) :: ei, u, v, rst, st, viol_cnt, pick_v, ch, base_f, peer_ch, best_ch
    integer(int32) :: k_adj, e_id, p_id, f_val
    real(real64) :: min_cost, sum_p, r_draw, acc_p
    integer(int64) :: rng_state, rnd_u, t0, t1, crate
    integer(int32), allocatable :: viol_vars(:)

    call system_clock(t0, crate)
    status_out = 0
    steps_used_out = 0
    float_ops_out = 0_int64

    allocate(x(num_vars), deg(num_vars), adj_off(num_vars + 1))
    allocate(adj_ei(2 * num_edges), adj_peer(2 * num_edges), adj_isu(2 * num_edges))
    allocate(edge_w(num_edges), ch_cost(0:num_ch - 1), probs(0:num_ch - 1), viol_vars(num_vars))

    deg = 0
    do ei = 1, num_edges
      u = edge_uv(1, ei) + 1
      v = edge_uv(2, ei) + 1
      deg(u) = deg(u) + 1
      deg(v) = deg(v) + 1
    end do
    adj_off(1) = 1
    do u = 1, num_vars
      adj_off(u + 1) = adj_off(u) + deg(u)
      deg(u) = 0
    end do
    do ei = 1, num_edges
      u = edge_uv(1, ei) + 1
      v = edge_uv(2, ei) + 1
      adj_ei(adj_off(u) + deg(u)) = ei
      adj_peer(adj_off(u) + deg(u)) = v
      adj_isu(adj_off(u) + deg(u)) = 1
      deg(u) = deg(u) + 1

      adj_ei(adj_off(v) + deg(v)) = ei
      adj_peer(adj_off(v) + deg(v)) = u
      adj_isu(adj_off(v) + deg(v)) = 0
      deg(v) = deg(v) + 1
    end do

    rng_state = iand(int(seed_in, int64), int(z'FFFFFFFF', int64))
    if (rng_state == 0_int64) rng_state = 1597_int64

    do rst = 1, max(1_int32, num_restarts)
      edge_w = 1.0_real64
      do u = 1, num_vars
        call next_rng(rng_state, rnd_u, r_draw)
        x(u) = int(mod(rnd_u, int(num_ch, int64)), int32)
      end do

      do st = 1, max_steps
        viol_cnt = 0
        do u = 1, num_vars
          do k_adj = adj_off(u), adj_off(u + 1) - 1
            e_id = adj_ei(k_adj)
            p_id = adj_peer(k_adj)
            base_f = (e_id - 1) * num_ch * num_ch
            if (adj_isu(k_adj) == 1) then
              f_val = forbid_mat(base_f + x(u) * num_ch + x(p_id) + 1)
            else
              f_val = forbid_mat(base_f + x(p_id) * num_ch + x(u) + 1)
            end if
            if (f_val /= 0) then
              viol_cnt = viol_cnt + 1
              viol_vars(viol_cnt) = u
              exit
            end if
          end do
        end do

        if (viol_cnt == 0) then
          assign_out(1:num_vars) = x(1:num_vars)
          status_out = 1
          call system_clock(t1)
          elapsed_us_out = int(((t1 - t0) * 1000000_int64) / max(1_int64, crate), int32)
          return
        end if

        steps_used_out = steps_used_out + 1
        call next_rng(rng_state, rnd_u, r_draw)
        pick_v = viol_vars(int(mod(rnd_u, int(viol_cnt, int64)), int32) + 1)

        min_cost = 1.0e30_real64
        do ch = 0, num_ch - 1
          ch_cost(ch) = 0.0_real64
          do k_adj = adj_off(pick_v), adj_off(pick_v + 1) - 1
            e_id = adj_ei(k_adj)
            p_id = adj_peer(k_adj)
            peer_ch = x(p_id)
            base_f = (e_id - 1) * num_ch * num_ch
            if (adj_isu(k_adj) == 1) then
              f_val = forbid_mat(base_f + ch * num_ch + peer_ch + 1)
            else
              f_val = forbid_mat(base_f + peer_ch * num_ch + ch + 1)
            end if
            if (f_val /= 0) then
              ch_cost(ch) = ch_cost(ch) + edge_w(e_id)
              float_ops_out = float_ops_out + 1_int64
            end if
          end do
          if (ch /= x(pick_v) .and. ch_cost(ch) < min_cost) min_cost = ch_cost(ch)
        end do

        sum_p = 0.0_real64
        do ch = 0, num_ch - 1
          if (ch == x(pick_v)) then
            probs(ch) = 0.0_real64
          else
            probs(ch) = exp(-2.5_real64 * (ch_cost(ch) - min_cost))
            sum_p = sum_p + probs(ch)
            float_ops_out = float_ops_out + 4_int64
          end if
        end do

        call next_rng(rng_state, rnd_u, r_draw)
        r_draw = r_draw * sum_p
        best_ch = mod(x(pick_v) + 1, num_ch)
        acc_p = 0.0_real64
        do ch = 0, num_ch - 1
          acc_p = acc_p + probs(ch)
          if (probs(ch) > 0.0_real64 .and. r_draw <= acc_p) then
            best_ch = ch
            exit
          end if
        end do
        x(pick_v) = best_ch

        if (mod(st, 16_int32) == 0) then
          do ei = 1, num_edges
            u = edge_uv(1, ei) + 1
            v = edge_uv(2, ei) + 1
            base_f = (ei - 1) * num_ch * num_ch
            if (forbid_mat(base_f + x(u) * num_ch + x(v) + 1) /= 0) then
              edge_w(ei) = min(100.0_real64, edge_w(ei) * 1.15_real64)
              float_ops_out = float_ops_out + 2_int64
            else
              edge_w(ei) = max(1.0_real64, edge_w(ei) * 0.98_real64)
              float_ops_out = float_ops_out + 2_int64
            end if
          end do
        end if
      end do
    end do

    call system_clock(t1)
    elapsed_us_out = int(((t1 - t0) * 1000000_int64) / max(1_int64, crate), int32)
  end subroutine solve_f2018_csp_f64

  ! ===========================================================================
  ! 4. Standard Fortran 2018 IEEE-754 real64 Partial-Pivoting Gaussian Elim
  ! ===========================================================================
  subroutine solve_f2018_lu_f64(m, mat_a_flat, vec_b_in, vec_x_out, status_out, elapsed_us_out, float_ops_out)
    integer(int32), intent(in) :: m
    real(real64), intent(in) :: mat_a_flat(m * m), vec_b_in(m)
    real(real64), intent(out) :: vec_x_out(m)
    integer(int32), intent(out) :: status_out, elapsed_us_out
    integer(int64), intent(out) :: float_ops_out

    real(real64), allocatable :: a(:, :), b(:)
    integer(int32) :: i, j, k, piv
    real(real64) :: max_v, tmp_v, fac, acc
    integer(int64) :: t0, t1, crate

    call system_clock(t0, crate)
    float_ops_out = 0_int64
    status_out = 1
    allocate(a(m, m), b(m))

    do i = 1, m
      b(i) = vec_b_in(i)
      do j = 1, m
        a(i, j) = mat_a_flat((i - 1) * m + j)
      end do
    end do

    do k = 1, m
      piv = k
      max_v = abs(a(k, k))
      do i = k + 1, m
        if (abs(a(i, k)) > max_v) then
          max_v = abs(a(i, k))
          piv = i
        end if
      end do
      if (max_v < 1.0e-18_real64) then
        status_out = 0
        vec_x_out = 0.0_real64
        call system_clock(t1)
        elapsed_us_out = int(((t1 - t0) * 1000000_int64) / max(1_int64, crate), int32)
        return
      end if
      if (piv /= k) then
        do j = k, m
          tmp_v = a(k, j); a(k, j) = a(piv, j); a(piv, j) = tmp_v
        end do
        tmp_v = b(k); b(k) = b(piv); b(piv) = tmp_v
      end if

      do i = k + 1, m
        fac = a(i, k) / a(k, k)
        a(i, k) = 0.0_real64
        do j = k + 1, m
          a(i, j) = a(i, j) - fac * a(k, j)
        end do
        b(i) = b(i) - fac * b(k)
        float_ops_out = float_ops_out + int(2 * (m - k) + 3, int64)
      end do
    end do

    do i = m, 1, -1
      acc = b(i)
      do j = i + 1, m
        acc = acc - a(i, j) * vec_x_out(j)
      end do
      vec_x_out(i) = acc / a(i, i)
      float_ops_out = float_ops_out + int(2 * (m - i) + 1, int64)
    end do

    call system_clock(t1)
    elapsed_us_out = int(((t1 - t0) * 1000000_int64) / max(1_int64, crate), int32)
  end subroutine solve_f2018_lu_f64

  ! ===========================================================================
  ! 5. Standard Fortran 2018 Simulated Annealing + Coordinate Search (12D Lattice)
  ! ===========================================================================
  pure subroutine eval_12d_objective(x, legal_out, score)
    integer(int32), intent(in) :: x(12)
    logical, intent(out) :: legal_out
    integer(int32), intent(out) :: score
    integer(int32) :: s_even, s_odd, pair_coupling, target_err, i

    ! Hard coupled invariants matching the 12-axis QCSP benchmark spec:
    !   1. sum(x(1..12)) <= 56
    !   2. adjacent channel exclusion (forbid_equal): x(2k-1) /= x(2k) for k=1..6
    !   3. balance invariant: abs(s_even - s_odd) <= 10
    s_even = 0
    s_odd = 0
    do i = 1, 12
      if (mod(i, 2) == 1) then
        s_odd = s_odd + x(i)
      else
        s_even = s_even + x(i)
      end if
    end do

    if (s_odd + s_even > 56) then
      legal_out = .false.; score = -10000; return
    end if
    if (abs(s_even - s_odd) > 10) then
      legal_out = .false.; score = -10000; return
    end if
    do i = 1, 6
      if (x(2 * i - 1) == x(2 * i)) then
        legal_out = .false.; score = -10000; return
      end if
    end do

    legal_out = .true.
    ! Multimodal non-linear coupled lattice objective:
    ! True global peak = 203 (near [7,4,6,2,7,5,1,6,5,2,6,3]), deceptive local trap = 178 near low x(1),x(5)
    target_err = abs(x(1) - 7) + abs(x(2) - 4) + abs(x(3) - 6) + abs(x(4) - 2) + &
                 abs(x(5) - 7) + abs(x(6) - 5) + abs(x(7) - 3) + abs(x(8) - 6) + &
                 abs(x(9) - 5) + abs(x(10) - 2) + abs(x(11) - 6) + abs(x(12) - 3)
    pair_coupling = min(x(1), x(5)) + min(x(3), x(11)) + min(x(4), x(10)) + &
                    3 * min(7 - x(1), 7 - x(5))
    score = 200 + pair_coupling - 6 * target_err
  end subroutine eval_12d_objective

  subroutine solve_f2018_sa12d_f64(max_evals, seed_in, best_score_out, best_x_out, evals_used_out, elapsed_us_out)
    integer(int32), intent(in) :: max_evals, seed_in
    integer(int32), intent(out) :: best_score_out, best_x_out(12), evals_used_out, elapsed_us_out

    integer(int32) :: cur_x(12), cand_x(12), cur_score, cand_score, ax, ax2
    real(real64) :: temp, r_draw, accept_p
    logical :: cur_ok, cand_ok
    integer(int64) :: rng_state, rnd_u, t0, t1, crate
    integer(int32) :: ev_i

    call system_clock(t0, crate)
    rng_state = iand(int(seed_in, int64), int(z'FFFFFFFF', int64))
    if (rng_state == 0_int64) rng_state = 1597_int64

    best_score_out = -10000
    best_x_out = 0
    evals_used_out = 0

    ! Random initialization
    do ax = 1, 12
      call next_rng(rng_state, rnd_u, r_draw)
      cur_x(ax) = int(mod(rnd_u, 8_int64), int32)
    end do
    call eval_12d_objective(cur_x, cur_ok, cur_score)
    evals_used_out = 1
    if (cur_ok) then
      best_score_out = cur_score
      best_x_out = cur_x
    end if

    do ev_i = 2, max_evals
      temp = max(0.35_real64, 18.0_real64 * (1.0_real64 - real(ev_i, real64) / real(max(2, max_evals), real64)))
      cand_x = cur_x
      call next_rng(rng_state, rnd_u, r_draw)
      ax = int(mod(rnd_u, 12_int64), int32) + 1
      call next_rng(rng_state, rnd_u, r_draw)
      cand_x(ax) = int(mod(rnd_u, 8_int64), int32)

      ! 25% coupled 2-axis move
      call next_rng(rng_state, rnd_u, r_draw)
      if (r_draw < 0.25_real64) then
        call next_rng(rng_state, rnd_u, r_draw)
        ax2 = int(mod(rnd_u, 12_int64), int32) + 1
        call next_rng(rng_state, rnd_u, r_draw)
        cand_x(ax2) = int(mod(rnd_u, 8_int64), int32)
      end if

      call eval_12d_objective(cand_x, cand_ok, cand_score)
      evals_used_out = evals_used_out + 1

      if (cand_ok) then
        if (cand_score > best_score_out) then
          best_score_out = cand_score
          best_x_out = cand_x
        end if
        if (.not. cur_ok .or. cand_score >= cur_score) then
          cur_x = cand_x
          cur_score = cand_score
          cur_ok = .true.
        else
          accept_p = exp(real(cand_score - cur_score, real64) / temp)
          call next_rng(rng_state, rnd_u, r_draw)
          if (r_draw < accept_p) then
            cur_x = cand_x
            cur_score = cand_score
          end if
        end if
      else if (.not. cur_ok) then
        cur_x = cand_x
      end if
    end do

    call system_clock(t1)
    elapsed_us_out = int(((t1 - t0) * 1000000_int64) / max(1_int64, crate), int32)
  end subroutine solve_f2018_sa12d_f64

end module ref_f2018_solvers_mod

program ref_f2018_daemon
  use, intrinsic :: iso_fortran_env, only: int32, int64, real64
  use, intrinsic :: iso_c_binding, only: c_int
  use ref_f2018_solvers_mod
  implicit none

  integer(c_int), parameter :: FD_IN = 0_c_int
  integer(c_int), parameter :: FD_OUT = 1_c_int
  integer(int32), target :: hdr(8), resp(8)
  integer(int32) :: cmd

  do
    if (.not. c_read_i32(FD_IN, hdr, 8_int32)) exit
    if (hdr(1) /= REF_MAGIC) exit
    cmd = hdr(2)

    if (cmd == CMD_CDCL_F64) then
      call handle_cdcl()
    else if (cmd == CMD_PROBSAT_F64) then
      call handle_probsat()
    else if (cmd == CMD_CSP_LS_F64) then
      call handle_csp()
    else if (cmd == CMD_LU_F64) then
      call handle_lu()
    else if (cmd == CMD_SA_OPT_F64) then
      call handle_sa12d()
    else
      exit
    end if
  end do

contains

  subroutine handle_cdcl()
    integer(int32) :: nv, nc, nl, max_conf, max_ms, seed_v, st, conf, props, el_us
    integer(int64) :: f_ops
    integer(int32), allocatable, target :: c_lens(:), f_lits(:), assign_out(:)

    nv = hdr(3); nc = hdr(4); nl = hdr(5); max_conf = hdr(6); max_ms = hdr(7); seed_v = hdr(8)
    allocate(c_lens(max(1, nc)), f_lits(max(1, nl)), assign_out(max(1, nv)))
    if (nc > 0) then; if (.not. c_read_i32(FD_IN, c_lens, nc)) stop 1; end if
    if (nl > 0) then; if (.not. c_read_i32(FD_IN, f_lits, nl)) stop 1; end if

    call solve_f2018_cdcl_f64(nv, nc, c_lens, f_lits, max_conf, max_ms, seed_v, st, assign_out, conf, props, el_us, f_ops)
    resp(1) = st; resp(2) = conf; resp(3) = props; resp(4) = el_us
    resp(5) = int(min(int(z'7FFFFFFF', int64), f_ops), int32)
    resp(6) = merge(nv, 0_int32, st == 1); resp(7) = 0; resp(8) = 0
    if (.not. c_write_i32(FD_OUT, resp, 8_int32)) stop 1
    if (st == 1 .and. nv > 0) then
      if (.not. c_write_i32(FD_OUT, assign_out, nv)) stop 1
    end if
  end subroutine handle_cdcl

  subroutine handle_probsat()
    integer(int32) :: nv, nc, max_fl, n_rst, seed_v, st, tot_fl, el_us
    integer(int64) :: f_ops
    integer(int32), allocatable, target :: flat3(:), assign_out(:)

    nv = hdr(3); nc = hdr(4); max_fl = hdr(5); n_rst = hdr(6); seed_v = hdr(7)
    allocate(flat3(max(3, 3 * nc)), assign_out(max(1, nv)))
    if (nc > 0) then; if (.not. c_read_i32(FD_IN, flat3, 3 * nc)) stop 1; end if

    call solve_f2018_probsat_f64(nv, nc, flat3, max_fl, n_rst, seed_v, st, assign_out, tot_fl, el_us, f_ops)
    resp(1) = st; resp(2) = tot_fl; resp(3) = el_us
    resp(4) = int(min(int(z'7FFFFFFF', int64), f_ops), int32)
    resp(5) = merge(nv, 0_int32, st == 1); resp(6) = 0; resp(7) = 0; resp(8) = 0
    if (.not. c_write_i32(FD_OUT, resp, 8_int32)) stop 1
    if (st == 1 .and. nv > 0) then
      if (.not. c_write_i32(FD_OUT, assign_out, nv)) stop 1
    end if
  end subroutine handle_probsat

  subroutine handle_csp()
    integer(int32) :: nv, nch, ne, max_st, n_rst, seed_v, st, used_st, el_us
    integer(int64) :: f_ops
    integer(int32), allocatable, target :: e_uv(:), f_mat(:), assign_out(:)

    nv = hdr(3); nch = hdr(4); ne = hdr(5); max_st = hdr(6); n_rst = hdr(7); seed_v = hdr(8)
    allocate(e_uv(max(2, 2 * ne)), f_mat(max(1, ne * nch * nch)), assign_out(max(1, nv)))
    if (ne > 0) then
      if (.not. c_read_i32(FD_IN, e_uv, 2 * ne)) stop 1
      if (.not. c_read_i32(FD_IN, f_mat, ne * nch * nch)) stop 1
    end if

    call solve_f2018_csp_f64(nv, nch, ne, e_uv, f_mat, max_st, n_rst, seed_v, st, assign_out, used_st, el_us, f_ops)
    resp(1) = st; resp(2) = used_st; resp(3) = el_us
    resp(4) = int(min(int(z'7FFFFFFF', int64), f_ops), int32)
    resp(5) = merge(nv, 0_int32, st == 1); resp(6) = 0; resp(7) = 0; resp(8) = 0
    if (.not. c_write_i32(FD_OUT, resp, 8_int32)) stop 1
    if (st == 1 .and. nv > 0) then
      if (.not. c_write_i32(FD_OUT, assign_out, nv)) stop 1
    end if
  end subroutine handle_csp

  subroutine handle_lu()
    integer(int32) :: m, st, el_us
    integer(int64) :: f_ops
    real(real64), allocatable, target :: mat_a(:), vec_b(:), vec_x(:)

    m = hdr(3)
    allocate(mat_a(m * m), vec_b(m), vec_x(m))
    if (.not. c_read_f64(FD_IN, mat_a, m * m)) stop 1
    if (.not. c_read_f64(FD_IN, vec_b, m)) stop 1

    call solve_f2018_lu_f64(m, mat_a, vec_b, vec_x, st, el_us, f_ops)
    resp(1) = st; resp(2) = el_us
    resp(3) = int(min(int(z'7FFFFFFF', int64), f_ops), int32)
    resp(4) = m; resp(5) = 0; resp(6) = 0; resp(7) = 0; resp(8) = 0
    if (.not. c_write_i32(FD_OUT, resp, 8_int32)) stop 1
    if (.not. c_write_f64(FD_OUT, vec_x, m)) stop 1
  end subroutine handle_lu

  subroutine handle_sa12d()
    integer(int32) :: max_ev, seed_v, best_sc, used_ev, el_us
    integer(int32), target :: best_x(12)

    max_ev = hdr(3); seed_v = hdr(4)
    call solve_f2018_sa12d_f64(max_ev, seed_v, best_sc, best_x, used_ev, el_us)
    resp(1) = best_sc; resp(2) = used_ev; resp(3) = el_us
    resp(4) = 12; resp(5) = 0; resp(6) = 0; resp(7) = 0; resp(8) = 0
    if (.not. c_write_i32(FD_OUT, resp, 8_int32)) stop 1
    if (.not. c_write_i32(FD_OUT, best_x, 12_int32)) stop 1
  end subroutine handle_sa12d

end program ref_f2018_daemon
