! Standard Modern Fortran 2018 (-O3 -mcpu=native -std=f2018) Heavy Optimization Baselines
!   1. CMD_WIRE_SA_F64 (1): IEEE real64 Simulated Annealing + 2-Opt Multi-Layer Wire Router (P<=64, C<=64)
!   2. CMD_DYN_WALK_F64(2): IEEE real64 Multi-Restart Adaptive Gaussian Box-Walk / SA for Out-of-Bounds Targets

module f2018_heavy_opt_mod
  use, intrinsic :: iso_fortran_env, only: int8, int32, int64, real64
  use, intrinsic :: iso_c_binding, only: c_int, c_size_t, c_ptrdiff_t, c_ptr, c_loc, c_f_pointer
  implicit none
  private

  public :: c_read_i32, c_write_i32, c_read_f64, c_write_f64
  public :: solve_f2018_wire_sa_f64
  public :: solve_f2018_dyn_walk_f64

  integer(int32), parameter, public :: HEAVY_MAGIC = 20184181_int32
  integer(int32), parameter, public :: CMD_WIRE_SA_F64  = 1_int32
  integer(int32), parameter, public :: CMD_DYN_WALK_F64 = 2_int32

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
      ok = .true.; return
    end if
    ok = c_read_bytes(fd, c_loc(arr(1)), int(n, c_size_t) * 4_c_size_t)
  end function c_read_i32

  function c_write_i32(fd, arr, n) result(ok)
    integer(c_int), intent(in) :: fd
    integer(int32), target, intent(in) :: arr(*)
    integer(int32), intent(in) :: n
    logical :: ok
    if (n <= 0) then
      ok = .true.; return
    end if
    ok = c_write_bytes(fd, c_loc(arr(1)), int(n, c_size_t) * 4_c_size_t)
  end function c_write_i32

  function c_read_f64(fd, arr, n) result(ok)
    integer(c_int), intent(in) :: fd
    real(real64), target, intent(out) :: arr(*)
    integer(int32), intent(in) :: n
    logical :: ok
    if (n <= 0) then
      ok = .true.; return
    end if
    ok = c_read_bytes(fd, c_loc(arr(1)), int(n, c_size_t) * 8_c_size_t)
  end function c_read_f64

  function c_write_f64(fd, arr, n) result(ok)
    integer(c_int), intent(in) :: fd
    real(real64), target, intent(in) :: arr(*)
    integer(int32), intent(in) :: n
    logical :: ok
    if (n <= 0) then
      ok = .true.; return
    end if
    ok = c_write_bytes(fd, c_loc(arr(1)), int(n, c_size_t) * 8_c_size_t)
  end function c_write_f64

  pure subroutine next_rng(state, rnd_u32, rnd_f64)
    integer(int64), intent(inout) :: state
    integer(int64), intent(out) :: rnd_u32
    real(real64), intent(out) :: rnd_f64
    state = ieor(state, ishft(state, 13))
    state = ieor(state, ishft(state, -17))
    state = ieor(state, ishft(state, 5))
    rnd_u32 = iand(state, int(z'FFFFFFFF', int64))
    rnd_f64 = real(rnd_u32, real64) / 4294967296.0_real64
  end subroutine next_rng

  pure subroutine eval_wire_routing(nw, ne, pin_targets, e_uv, e_hard, tracks, score_f64, crossings, hard_viol)
    integer(int32), intent(in) :: nw, ne
    integer(int32), intent(in) :: pin_targets(nw), e_uv(2 * ne), e_hard(ne), tracks(nw)
    real(real64), intent(out) :: score_f64
    integer(int32), intent(out) :: crossings, hard_viol
    integer(int32) :: i, ei, u, v, cu, cv

    score_f64 = 400.0_real64
    crossings = 0
    hard_viol = 0

    do i = 1, nw
      score_f64 = score_f64 - real(abs(tracks(i) - pin_targets(i)), real64) * 0.55_real64
    end do

    do ei = 1, ne
      u = e_uv(2 * ei - 1) + 1
      v = e_uv(2 * ei) + 1
      cu = tracks(u)
      cv = tracks(v)
      if (e_hard(ei) /= 0 .and. cu == cv) then
        hard_viol = hard_viol + 1
        crossings = crossings + 1
        score_f64 = score_f64 - 25.0_real64
      else if (iand(cu, 1_int32) == iand(cv, 1_int32) .and. cu > cv) then
        crossings = crossings + 1
        score_f64 = score_f64 - 3.5_real64
      end if
    end do
  end subroutine eval_wire_routing

  subroutine solve_f2018_wire_sa_f64(nw, nt, ne, pin_targets, e_uv, e_hard, max_evals, seed_in, &
                                     best_milli_out, best_cross_out, best_hard_out, elapsed_us_out, best_tracks_out)
    integer(int32), intent(in) :: nw, nt, ne, max_evals, seed_in
    integer(int32), intent(in) :: pin_targets(nw), e_uv(2 * ne), e_hard(ne)
    integer(int32), intent(out) :: best_milli_out, best_cross_out, best_hard_out, elapsed_us_out
    integer(int32), intent(out) :: best_tracks_out(nw)

    integer(int32), allocatable :: cur_t(:), cand_t(:)
    real(real64) :: cur_sc, cand_sc, best_sc, temp, r_draw, acc_p
    integer(int32) :: cur_cr, cur_hv, cand_cr, cand_hv, i, ev, w1, w2, tmp_c
    integer(int64) :: rng_state, rnd_u, t0, t1, crate

    call system_clock(t0, crate)
    allocate(cur_t(nw), cand_t(nw))
    rng_state = iand(int(seed_in, int64), int(z'FFFFFFFF', int64))
    if (rng_state == 0_int64) rng_state = 4181_int64

    do i = 1, nw
      call next_rng(rng_state, rnd_u, r_draw)
      cur_t(i) = int(mod(rnd_u, int(nt, int64)), int32)
    end do

    call eval_wire_routing(nw, ne, pin_targets, e_uv, e_hard, cur_t, cur_sc, cur_cr, cur_hv)
    best_sc = -1.0e9_real64
    best_cross_out = ne
    best_hard_out = ne
    best_tracks_out = cur_t

    if (cur_hv == 0) then
      best_sc = cur_sc
      best_cross_out = cur_cr
      best_hard_out = 0
    end if

    do ev = 1, max_evals
      temp = max(0.25_real64, 14.0_real64 * (1.0_real64 - real(ev, real64) / real(max(1, max_evals), real64)))
      cand_t = cur_t
      call next_rng(rng_state, rnd_u, r_draw)
      w1 = int(mod(rnd_u, int(nw, int64)), int32) + 1

      call next_rng(rng_state, rnd_u, r_draw)
      if (r_draw < 0.30_real64) then
        ! Standard 2-opt random wire track swap
        call next_rng(rng_state, rnd_u, r_draw)
        w2 = int(mod(rnd_u, int(nw, int64)), int32) + 1
        tmp_c = cand_t(w1)
        cand_t(w1) = cand_t(w2)
        cand_t(w2) = tmp_c
      else
        call next_rng(rng_state, rnd_u, r_draw)
        cand_t(w1) = int(mod(rnd_u, int(nt, int64)), int32)
      end if

      call eval_wire_routing(nw, ne, pin_targets, e_uv, e_hard, cand_t, cand_sc, cand_cr, cand_hv)

      if (cand_hv == 0 .and. cand_sc > best_sc) then
        best_sc = cand_sc
        best_cross_out = cand_cr
        best_hard_out = 0
        best_tracks_out = cand_t
      else if (best_hard_out > 0 .and. (cand_hv < best_hard_out .or. (cand_hv == best_hard_out .and. cand_sc > best_sc))) then
        best_sc = cand_sc
        best_cross_out = cand_cr
        best_hard_out = cand_hv
        best_tracks_out = cand_t
      end if

      if (cand_sc >= cur_sc) then
        cur_t = cand_t
        cur_sc = cand_sc
      else
        acc_p = exp((cand_sc - cur_sc) / temp)
        call next_rng(rng_state, rnd_u, r_draw)
        if (r_draw < acc_p) then
          cur_t = cand_t
          cur_sc = cand_sc
        end if
      end if
    end do

    call system_clock(t1)
    best_milli_out = int(nint(best_sc * 1000.0_real64), int32)
    elapsed_us_out = int(((t1 - t0) * 1000000_int64) / max(1_int64, crate), int32)
  end subroutine solve_f2018_wire_sa_f64

  subroutine solve_f2018_dyn_walk_f64(tx, ty, tk, tol_xy, max_evals, num_restarts, seed_in, &
                                      found_out, best_x_out, best_y_out, best_k_out, evals_used_out, elapsed_us_out)
    real(real64), intent(in) :: tx, ty, tol_xy
    integer(int32), intent(in) :: tk, max_evals, num_restarts, seed_in
    integer(int32), intent(out) :: found_out, best_k_out, evals_used_out, elapsed_us_out
    real(real64), intent(out) :: best_x_out, best_y_out

    real(real64) :: cur_x, cur_y, cand_x, cand_y, cur_obj, cand_obj, best_feas_obj, best_infeas_err
    real(real64) :: step_xy, temp, r1, r2, acc_p, err_xy
    integer(int32) :: cur_k, cand_k, rst, ev, per_rst, dk
    logical :: cand_feas
    integer(int64) :: rng_state, rnd_u, t0, t1, crate

    call system_clock(t0, crate)
    rng_state = iand(int(seed_in, int64), int(z'FFFFFFFF', int64))
    if (rng_state == 0_int64) rng_state = 2584_int64

    found_out = 0
    best_x_out = 4.0_real64
    best_y_out = 0.0_real64
    best_k_out = 5
    evals_used_out = 0
    best_feas_obj = -1.0e18_real64
    best_infeas_err = 1.0e18_real64
    per_rst = max(100, max_evals / max(1, num_restarts))

    do rst = 1, max(1, num_restarts)
      ! Starts inside the exact same blind initial prior box [0, 8] x [-4, 4] x [0, 10]
      call next_rng(rng_state, rnd_u, r1)
      cur_x = r1 * 8.0_real64
      call next_rng(rng_state, rnd_u, r1)
      cur_y = -4.0_real64 + r1 * 8.0_real64
      call next_rng(rng_state, rnd_u, r1)
      cur_k = int(r1 * 11.0_real64, int32)
      cur_obj = 100.0_real64 - ((cur_x - tx)**2 + (cur_y - ty)**2 + real((cur_k - tk)**2, real64))

      do ev = 1, per_rst
        evals_used_out = evals_used_out + 1
        step_xy = 2.5_real64 * (1.0_real64 - 0.75_real64 * real(ev, real64) / real(per_rst, real64))
        temp = max(0.15_real64, 25.0_real64 * (1.0_real64 - real(ev, real64) / real(per_rst, real64)))

        call next_rng(rng_state, rnd_u, r1)
        call next_rng(rng_state, rnd_u, r2)
        cand_x = cur_x + (r1 - 0.5_real64) * 2.0_real64 * step_xy
        cand_y = cur_y + (r2 - 0.5_real64) * 2.0_real64 * step_xy
        call next_rng(rng_state, rnd_u, r1)
        dk = int(mod(rnd_u, 5_int64), int32) - 2
        cand_k = cur_k + dk

        cand_obj = 100.0_real64 - ((cand_x - tx)**2 + (cand_y - ty)**2 + real((cand_k - tk)**2, real64))
        cand_feas = (abs(cand_x - tx) <= tol_xy) .and. (abs(cand_y - ty) <= tol_xy) .and. (cand_k == tk)

        if (cand_feas) then
          found_out = 1
          if (cand_obj > best_feas_obj) then
            best_feas_obj = cand_obj
            best_x_out = cand_x
            best_y_out = cand_y
            best_k_out = cand_k
          end if
        else if (found_out == 0) then
          err_xy = sqrt((cand_x - tx)**2 + (cand_y - ty)**2 + real((cand_k - tk)**2, real64))
          if (err_xy < best_infeas_err) then
            best_infeas_err = err_xy
            best_x_out = cand_x
            best_y_out = cand_y
            best_k_out = cand_k
          end if
        end if

        if (cand_obj >= cur_obj) then
          cur_x = cand_x; cur_y = cand_y; cur_k = cand_k; cur_obj = cand_obj
        else
          acc_p = exp(max(-60.0_real64, (cand_obj - cur_obj) / temp))
          call next_rng(rng_state, rnd_u, r1)
          if (r1 < acc_p) then
            cur_x = cand_x; cur_y = cand_y; cur_k = cand_k; cur_obj = cand_obj
          end if
        end if
      end do
    end do

    call system_clock(t1)
    elapsed_us_out = int(((t1 - t0) * 1000000_int64) / max(1_int64, crate), int32)
  end subroutine solve_f2018_dyn_walk_f64

end module f2018_heavy_opt_mod

program f2018_heavy_opt_daemon
  use, intrinsic :: iso_fortran_env, only: int32, real64
  use, intrinsic :: iso_c_binding, only: c_int
  use f2018_heavy_opt_mod
  implicit none

  integer(c_int), parameter :: FD_IN = 0_c_int
  integer(c_int), parameter :: FD_OUT = 1_c_int
  integer(int32), target :: hdr(8), resp(8)
  integer(int32) :: cmd

  do
    if (.not. c_read_i32(FD_IN, hdr, 8_int32)) exit
    if (hdr(1) /= HEAVY_MAGIC) exit
    cmd = hdr(2)
    if (cmd == CMD_WIRE_SA_F64) then
      call handle_wire_sa()
    else if (cmd == CMD_DYN_WALK_F64) then
      call handle_dyn_walk()
    else
      exit
    end if
  end do

contains

  subroutine handle_wire_sa()
    integer(int32) :: nw, nt, ne, max_ev, seed_v, b_milli, b_cr, b_hv, el_us
    integer(int32), allocatable, target :: pin_t(:), e_uv(:), e_hard(:), best_t(:)

    nw = hdr(3); nt = hdr(4); ne = hdr(5); max_ev = hdr(6); seed_v = hdr(7)
    allocate(pin_t(nw), e_uv(max(2, 2 * ne)), e_hard(max(1, ne)), best_t(nw))
    if (.not. c_read_i32(FD_IN, pin_t, nw)) stop 1
    if (ne > 0) then
      if (.not. c_read_i32(FD_IN, e_uv, 2 * ne)) stop 1
      if (.not. c_read_i32(FD_IN, e_hard, ne)) stop 1
    end if

    call solve_f2018_wire_sa_f64(nw, nt, ne, pin_t, e_uv, e_hard, max_ev, seed_v, &
                                 b_milli, b_cr, b_hv, el_us, best_t)
    resp(1) = b_milli; resp(2) = b_cr; resp(3) = b_hv; resp(4) = el_us
    resp(5) = nw; resp(6) = 0; resp(7) = 0; resp(8) = 0
    if (.not. c_write_i32(FD_OUT, resp, 8_int32)) stop 1
    if (.not. c_write_i32(FD_OUT, best_t, nw)) stop 1
  end subroutine handle_wire_sa

  subroutine handle_dyn_walk()
    integer(int32) :: tk, max_ev, n_rst, seed_v, found_v, bk, used_ev, el_us
    real(real64), target :: f_in(3), f_out(2)

    tk = hdr(3); max_ev = hdr(4); n_rst = hdr(5); seed_v = hdr(6)
    if (.not. c_read_f64(FD_IN, f_in, 3_int32)) stop 1

    call solve_f2018_dyn_walk_f64(f_in(1), f_in(2), tk, f_in(3), max_ev, n_rst, seed_v, &
                                  found_v, f_out(1), f_out(2), bk, used_ev, el_us)
    resp(1) = found_v; resp(2) = bk; resp(3) = used_ev; resp(4) = el_us
    resp(5) = 2; resp(6) = 0; resp(7) = 0; resp(8) = 0
    if (.not. c_write_i32(FD_OUT, resp, 8_int32)) stop 1
    if (.not. c_write_f64(FD_OUT, f_out, 2_int32)) stop 1
  end subroutine handle_dyn_walk

end program f2018_heavy_opt_daemon
