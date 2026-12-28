-- A block ends every introduction involving that pair, including a match.
DELETE FROM warm_intros
WHERE EXISTS (
  SELECT 1 FROM connection_blocks
  WHERE owner IN (proposer, first, second) AND peer IN (proposer, first, second)
) OR EXISTS (
  SELECT 1 FROM note_blocks
  WHERE owner IN (proposer, first, second) AND peer IN (proposer, first, second)
) OR ((first_accepted = 0 OR second_accepted = 0) AND (
  EXISTS (SELECT 1 FROM connections c WHERE c.pair_low = warm_intros.pair_low AND c.pair_high = warm_intros.pair_high)
  OR EXISTS (SELECT 1 FROM connection_cooldowns c
    WHERE c.requester IN (first, second) AND c.recipient IN (first, second) AND c.until > unixepoch() * 1000)
));

CREATE TRIGGER warm_intros_on_connection_block AFTER INSERT ON connection_blocks
BEGIN
  DELETE FROM warm_intros
  WHERE NEW.owner IN (proposer, first, second) AND NEW.peer IN (proposer, first, second);
END;
CREATE TRIGGER warm_intros_on_note_block AFTER INSERT ON note_blocks
BEGIN
  DELETE FROM warm_intros
  WHERE NEW.owner IN (proposer, first, second) AND NEW.peer IN (proposer, first, second);
END;

-- A direct request supersedes an unanswered introduction, even if withdrawn.
CREATE TRIGGER warm_intros_on_request AFTER INSERT ON connections
BEGIN
  DELETE FROM warm_intros WHERE pair_low = NEW.pair_low AND pair_high = NEW.pair_high
    AND (first_accepted = 0 OR second_accepted = 0);
END;
