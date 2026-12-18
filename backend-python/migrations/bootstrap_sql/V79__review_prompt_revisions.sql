CREATE TABLE review_prompt_revisions (
    template_key VARCHAR(96) NOT NULL,
    revision INT NOT NULL,
    body MEDIUMTEXT NOT NULL,
    created_at DATETIME NOT NULL,
    PRIMARY KEY (template_key, revision)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE agent_prompt_snapshots (
    run_id BIGINT NOT NULL PRIMARY KEY,
    snapshot_json MEDIUMTEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
